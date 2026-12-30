#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

case "${1:-}" in
  ''|--fast|--install) ;;
  *) printf 'Usage: %s [--fast|--install]\n' "$0" >&2; exit 2 ;;
esac

python3 -B - "${1:-}" <<'PY'
import ast
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

mode = sys.argv[1]
root = Path.cwd()
dashboard = root / "dashboard"
subprocess.run([sys.executable, str(root / "scripts/build.py"), "--check"], check=True)
manifest_path = dashboard / "manifest.json"
manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
yaml_text = (root / "plugin.yaml").read_text(encoding="utf-8")


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def asset(key, suffix):
    relative = manifest.get(key, "")
    require(isinstance(relative, str) and relative, f"Missing dashboard asset: {key}")
    target = (dashboard / relative).resolve()
    require(
        target.is_relative_to(dashboard) and target.suffix == suffix
        and target.is_file() and target.stat().st_size > 0,
        f"Invalid dashboard {key}: {relative}",
    )
    return target


name = manifest.get("name")
version = manifest.get("version")
require(name == "hermes-qg" and re.search(r"^name: hermes-qg$", yaml_text, re.M),
        "The installation and dashboard manifests must both use hermes-qg")
require(isinstance(version, str) and re.fullmatch(r"\d+\.\d+\.\d+", version),
        "The dashboard must have a release version")
require(re.search(rf'^version: "{re.escape(version)}"$', yaml_text, re.M),
        "The installation and dashboard versions must match")
require(manifest.get("tab", {}).get("path") == "/qg", "Expected dashboard route /qg")
entry = asset("entry", ".js")
stylesheet = asset("css", ".css")
desktop_entry = root / "desktop/plugin.js"
release_files = [root / "plugin.yaml", root / "__init__.py", manifest_path, entry, stylesheet,
                 desktop_entry, dashboard / "fonts/OFL.txt"]
for directory in ("cockpit", "frame", "pwa"):
    release_files.extend(path for path in sorted((dashboard / directory).rglob("*")) if path.is_file())
if manifest.get("api"):
    release_files.append(asset("api", ".py"))
for file in release_files:
    if file.suffix == ".py":
        ast.parse(file.read_text(encoding="utf-8"), filename=str(file))
subprocess.run(["node", "--check", str(entry)], check=True)
subprocess.run(["node", "--input-type=module", "--check"],
               input=desktop_entry.read_bytes(), check=True)
print(f"Valid Dashboard and Webapp assets for {name} {version}", flush=True)

if mode == "--fast":
    raise SystemExit(0)

hermes = shutil.which(os.environ.get("HERMES_QG_TEST_COMMAND", "hermes"))
require(hermes, "Install Hermes or set HERMES_QG_TEST_COMMAND to its executable")

with TemporaryDirectory(prefix="hermes-qg-check-") as tmp:
    home = Path(tmp)
    hermes_home = home / ".hermes"
    isolated = {
        "PATH": os.environ["PATH"],
        "HOME": str(home),
        "HERMES_HOME": str(hermes_home),
        "XDG_CONFIG_HOME": str(home / ".config"),
        "XDG_CACHE_HOME": str(home / ".cache"),
        "XDG_DATA_HOME": str(home / ".local" / "share"),
        "XDG_STATE_HOME": str(home / ".local" / "state"),
        "GIT_TERMINAL_PROMPT": "0",
        "PYTHONDONTWRITEBYTECODE": "1",
    }
    subprocess.run([hermes, "plugins", "validate", str(root), "--require-sdk"],
                   cwd=home, env=isolated, check=True, stdin=subprocess.DEVNULL, timeout=180)
    if mode == "--install":
        test_source = os.environ.get("HERMES_QG_INSTALL_SOURCE", root.as_uri())
        subprocess.run([hermes, "plugins", "install", test_source, "--enable"],
                       cwd=home, env=isolated, check=True, stdin=subprocess.DEVNULL, timeout=180)
        installed = hermes_home / "plugins" / name
        for source in release_files:
            relative = source.relative_to(root)
            target = installed / relative
            require(target.is_file() and source.read_bytes() == target.read_bytes(),
                    f"Installed {relative} differs from the working tree. Commit the release files first.")
        config = (hermes_home / "config.yaml").read_text(encoding="utf-8")
        require(re.search(rf"^\s*- {re.escape(name)}\s*$", config, re.M),
                f"The isolated profile did not enable {name}")
        print(f"Installed and enabled {name} {version} in a temporary profile")
PY
