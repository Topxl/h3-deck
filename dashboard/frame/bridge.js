/* Runs inside the QG document. Hermes authentication and network stay in the host. */
(() => {
  const anchor = window.location.href.split("#")[0];
  const bank = new Map();
  let sequence = 0;
  let connect;
  const ready = new Promise(resolve => { connect = resolve; });
  window.QG_HERMES = true;
  window.VUES = {};
  const projectBrands = new Map([
    ["github.com", "github"], ["docs.github.com", "github"],
    ["obsidian.md", "obsidian"], ["help.obsidian.md", "obsidian"],
    ["t.me", "telegram"], ["telegram.org", "telegram"],
    ["home-assistant.io", "home-assistant"], ["my.home-assistant.io", "home-assistant"],
  ]);
  window.QG_PROJECT_BRAND = link => {
    try {
      const url = new URL(link);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return;
      return projectBrands.get(url.hostname.replace(/^www\./, ""));
    } catch { /* A project without a supported link keeps its initials. */ }
  };

  window.addEventListener("message", function init(event) {
    if (event.source !== window.parent || event.origin !== location.origin
      || event.data?.type !== "qg-connect" || !event.ports[0]) return;
    window.removeEventListener("message", init);
    const port = event.ports[0];
    port.onmessage = ({ data }) => {
      const resolve = bank.get(data.id);
      bank.delete(data.id);
      resolve?.(data);
    };
    connect(port);
    port.postMessage({ type: "qg-ready" });
  });

  const profile = new URLSearchParams(location.search).get("profile") || "default";
  const namespace = "hermes-qg:" + encodeURIComponent(profile) + ":";
  for (const method of ["getItem", "setItem", "removeItem"]) {
    const operation = Storage.prototype[method];
    Storage.prototype[method] = function (key, ...args) {
      return operation.call(this, namespace + key, ...args);
    };
  }
  const openDb = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function (name, ...args) {
    return openDb.call(this, namespace + name, ...args);
  };

  const fetchAsset = window.fetch.bind(window);
  window.fetch = async (url, options = {}) => {
    const path = String(url);
    if (path.startsWith("data:") || path.startsWith("blob:")) return fetchAsset(url, options);
    if (!path.startsWith("/api/")) return new Response(null, { status: 404 });
    const port = await ready;
    options.signal?.throwIfAborted();
    const id = ++sequence;
    let abort;
    try {
      const response = await new Promise((resolve, reject) => {
        abort = () => {
          bank.delete(id);
          port.postMessage({ cancel: id });
          reject(options.signal.reason);
        };
        options.signal?.addEventListener("abort", abort, { once: true });
        bank.set(id, resolve);
        port.postMessage({ id, path, body: options.body ?? null, method: options.method || "GET" });
      });
      return new Response(JSON.stringify(response.result), {
        status: response.status, headers: { "content-type": "application/json" },
      });
    } finally {
      options.signal?.removeEventListener("abort", abort);
    }
  };

  // The upstream pages use named routes. Inside the Hermes tab the same
  // destinations live in the frame's own history, without changing the host URL.
  const pages = { "/chat": "lanceur", "/activite": "carte", "/usage": "conso",
    "/hermes": "configuration", "/taches": "taches", "/sante": "sante" };
  function inFrame(url) {
    if (typeof url !== "string" || !url.startsWith("/")) return url;
    const parsed = new URL(url, location.origin);
    const page = pages[parsed.pathname];
    return page ? anchor + "#" + page + (parsed.searchParams.get("conversation")
      ? "/" + parsed.searchParams.get("conversation") : "") : undefined;
  }
  for (const name of ["pushState", "replaceState"]) {
    const method = history[name].bind(history);
    history[name] = (state, title, url) => method(state, title, inFrame(url));
  }
  document.addEventListener("click", event => {
    const link = event.target.closest?.("a[href]");
    if (!link) return;
    const href = link.getAttribute("href");
    if (href.startsWith("/") && !href.startsWith("//")) {
      const local = inFrame(href);
      event.preventDefault();
      if (local) location.hash = local.split("#")[1];
    } else if (/^https?:\/\//i.test(href)) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
  }, true);
})();
