const current = new URL(location.href);
const profile = current.pathname.split("/").at(-4);
const scoped = profile?.startsWith("@") && profile.length > 1;
const webapp = current.searchParams.get("surface") === "webapp";
const start = new URL(scoped ? "../../../../" : "../../../", current);
if (webapp) start.searchParams.set("qg-launch", "1");
else start.pathname += "qg";
if (scoped) {
  start.searchParams.set("profile", decodeURIComponent(profile.slice(1)));
}

async function launchWebapp() {
  try {
    const response = await fetch(start, { redirect: "manual", cache: "no-store" });
    if (response.type === "opaqueredirect") {
      const login = new URL("login", start);
      login.searchParams.set("next", start.pathname + start.search + start.hash);
      return location.replace(login.href);
    }
  } catch { /* Let Hermes display the navigation error if the server is unavailable. */ }
  location.replace(start.href);
}

if (webapp) launchWebapp();
else location.replace(start.href);
