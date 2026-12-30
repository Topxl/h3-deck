function QgInstall({ assetRoot, manifest }) {
  const [prompt, setPrompt] = useState(null);
  const [help, setHelp] = useState(false);
  const [installed, setInstalled] = useState(false);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  useEffect(() => {
    function setLink(rel, href, credentials = false) {
      const existing = document.head.querySelector('link[rel="' + rel + '"]');
      const link = existing || document.createElement("link");
      const previous = link.getAttribute("href");
      const previousCredentials = link.getAttribute("crossorigin");
      link.rel = rel;
      if (credentials) link.crossOrigin = "use-credentials";
      link.href = href;
      if (!existing) document.head.append(link);
      return () => {
        if (!existing) {
          link.remove();
          return;
        }
        if (previous === null) link.removeAttribute("href");
        else link.setAttribute("href", previous);
        if (credentials && previousCredentials === null) link.removeAttribute("crossorigin");
        else if (credentials) link.setAttribute("crossorigin", previousCredentials);
      };
    }

    const restoreManifest = setLink("manifest", assetRoot + "pwa/" + manifest, true);
    const restoreIcon = setLink("apple-touch-icon", assetRoot + "pwa/icon-192.png");
    const offer = event => {
      event.preventDefault();
      setPrompt(event);
    };
    const complete = () => {
      setInstalled(true);
      setPrompt(null);
      setHelp(false);
    };
    window.addEventListener("beforeinstallprompt", offer);
    window.addEventListener("appinstalled", complete);
    return () => {
      window.removeEventListener("beforeinstallprompt", offer);
      window.removeEventListener("appinstalled", complete);
      restoreManifest();
      restoreIcon();
    };
  }, [assetRoot, manifest]);

  async function install() {
    if (!prompt) {
      setHelp(value => !value);
      return;
    }
    setPrompt(null);
    try { await prompt.prompt(); }
    catch { setHelp(true); }
  }

  if (standalone || installed) return null;
  return h("div", { className: "hqg-install" },
    h("button", {
      type: "button", className: "hqg-install-button", onClick: install, "aria-expanded": help,
    }, "Install H3 Deck"),
    help && h("p", null,
      apple ? "In Safari, tap Share, then Add to Home Screen."
        : "Open the browser menu and choose Install app or Add to Home Screen."));
}
