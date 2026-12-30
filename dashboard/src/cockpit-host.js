const COCKPIT_API = "/api/plugins/hermes-qg";

function createCockpitHost(profile, storage, openConversation) {
  const fetchJSON = (path, init) => SDK.fetchJSON(chatScopedPath(path.split("?")[0], profile,
    new URLSearchParams(path.split("?")[1] || "")), init);
  const canNotify = () => typeof window.Notification === "function";
  const notifications = () => storage.read("notifications", { enabled: false, start: "", end: "" });
  function onComplete({ id }) {
    const { enabled, start, end } = notifications();
    if (!enabled || !canNotify() || Notification.permission !== "granted" || !document.hidden) return;
    const now = new Date().toTimeString().slice(0, 5);
    if (start && end && start !== end && (start < end ? start <= now && now < end : now >= start || now < end)) return;
    try {
      const notice = new Notification("Your response is ready in H3 Deck", { tag: "hermes-qg:" + profile + ":" + id });
      notice.onclick = () => { window.focus(); openConversation(id); notice.close(); };
    } catch { /* Some mobile hosts require a service worker for notifications. */ }
  }
  const chat = createCockpitChat({ profile, fetchJSON, storage, onComplete });
  const tasks = createCockpitTaskService({ fetchJSON });
  const ideas = createCockpitIdeaService({ fetchJSON, chat });
  const activity = typeof createCockpitActivity === "function" ? createCockpitActivity({ fetchJSON }) : null;
  const settings = typeof createCockpitSettings === "function" ? createCockpitSettings({ fetchJSON, storage }) : null;
  const doctorLife = new AbortController();
  const array = Array.isArray;
  const doctorRoutes = [
    ["/api/sessions?limit=1", "Chat history", data => array(data?.sessions) && !Object.keys(data.storage || {}).length],
    ["/api/chat/workspaces", "Workspaces", data => array(data?.projects) && array(data?.repos)],
    [COCKPIT_API + "/projects", "Projects", data => array(data?.projects)],
    [COCKPIT_API + "/canvas", "Canvas", data => data?.tri === null || (data?.tri && typeof data.tri === "object" && !array(data.tri))],
    [COCKPIT_API + "/tasks", "Tasks", array],
    [COCKPIT_API + "/usage?days=1", "Spending", data => data?.totals && array(data.daily) && array(data.by_model)],
    [COCKPIT_API + "/ideas", "Your ideas", data => array(data?.decisions) && array(data?.refreshes) && array(data?.preferences)],
  ];
  let doctorTimer;
  let doctorStart;
  let serviceResults;
  let servicesCheckedAt = 0;
  let triedRepair = false;
  let doctorRepair;

  function startDoctor() {
    return doctorStart ||= fetchJSON(COCKPIT_API + "/doctor", {
      method: "POST", signal: doctorLife.signal,
      headers: { "Content-Type": "application/json" }, body: "{}",
    }).then(report => {
      triedRepair = true;
      doctorRepair = report.checks.find(check => check.id === "storage" && check.state === "repaired") || doctorRepair;
      return report;
    }).finally(() => {
      doctorStart = undefined;
      serviceResults = undefined;
    });
  }

  async function checkDoctor() {
    try {
      const report = await fetchJSON(COCKPIT_API + "/doctor", { signal: doctorLife.signal });
      const needsRepair = report.checks.some(check => check.id === "storage" && check.state === "pending");
      if (report.state === "pending" || (needsRepair && !triedRepair)) await startDoctor();
      if (report.state === "blocked" && !doctorLife.signal.aborted) {
        doctorTimer = setTimeout(checkDoctor, 30_000);
      }
      await checkDoctorServices();
    } catch {
      if (!doctorLife.signal.aborted) doctorTimer = setTimeout(checkDoctor, 30_000);
    }
  }
  doctorTimer = setTimeout(checkDoctor, 0);

  async function checkDoctorRoute([url, label, valid]) {
    for (let attempt = 0; attempt < 2; attempt++) {
      doctorLife.signal.throwIfAborted();
      const request = new AbortController();
      const cancel = () => request.abort();
      doctorLife.signal.addEventListener("abort", cancel, { once: true });
      const timeout = setTimeout(cancel, 5000);
      try {
        const data = await fetchJSON(url, { signal: request.signal });
        if (!valid(data)) return { label, state: "error", detail: "Incomplete response from Hermes: " + url };
        if (url === COCKPIT_API + "/ideas" && !array(data.tickets)) {
          return { label, state: "warning", detail: "History is available. Kanban tickets are unavailable." };
        }
        return { label, state: "ok", detail: "Profile access confirmed." };
      } catch (error) {
        doctorLife.signal.throwIfAborted();
        const status = Number(error.status);
        if (attempt || (status >= 400 && status < 500 && status !== 408)) {
          const code = status >= 400 && status <= 599 ? " (HTTP " + status + ")" : "";
          return { label, state: "error", detail: "Route unavailable" + code + ": " + url };
        }
      } finally {
        clearTimeout(timeout);
        doctorLife.signal.removeEventListener("abort", cancel);
      }
    }
  }

  function checkDoctorServices(refresh = false) {
    if (refresh || !serviceResults || Date.now() - servicesCheckedAt > 30_000) {
      servicesCheckedAt = Date.now();
      serviceResults = Promise.all(doctorRoutes.map(checkDoctorRoute));
    }
    return serviceResults;
  }

  async function doctorReport(signal, refresh) {
    let report = await fetchJSON(COCKPIT_API + "/doctor", { signal });
    if (refresh && (report.state === "pending"
      || report.checks.some(check => check.id === "storage" && check.state === "pending"))) {
      report = await startDoctor();
    }
    const checks = await checkDoctorServices(refresh);
    signal?.throwIfAborted();
    const localChecks = report.checks.map(check =>
      doctorRepair && check.id === "storage" && check.state === "ok" ? doctorRepair : check);
    return { ...report, checks: [...localChecks, ...checks] };
  }

  return {
    close() {
      clearTimeout(doctorTimer);
      doctorLife.abort();
      chat.close();
    },
    async request({ path, action, body, signal }) {
      const request = { path, action, body, signal };
      if (path === "/api/stack") {
        const [accueil, suivi] = await Promise.all([
          activity?.({ ...request, action: "lire_accueil" }).catch(() => null),
          settings?.loadUsage?.().catch(() => null),
        ]);
        return { cockpit: { maintenant: Date.now() / 1000 }, genere: Date.now() / 1000, ...accueil, ...suivi };
      }
      if (path === "/api/idees") return ideas.request(request);
      if (path === "/api/qg-notifications") {
        if (action === "save") {
          const validTime = value => value === "" || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
          if (typeof body.enabled !== "boolean" || !validTime(body.start) || !validTime(body.end)) {
            throw Object.assign(new Error("Invalid quiet hours."), { status: 422 });
          }
          storage.write("notifications", { enabled: body.enabled, start: body.start, end: body.end });
        }
        return { ...notifications(), available: canNotify() };
      }
      if (path === "/api/vocal" && action === "vocal") return fetchJSON(COCKPIT_API + "/voice", {
        method: "POST", signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio: body.audio, mime: body.mime }),
      });
      if (path === "/api/qg-read-aloud" && action === "speak") return fetchJSON(COCKPIT_API + "/voice/speak", {
        method: "POST", signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: body.text }),
      });
      if (path === "/api/qg-health") return fetchJSON(COCKPIT_API + "/health", { signal });
      if (path === "/api/qg-doctor") return doctorReport(signal, action === "refresh");
      if (path === "/api/espace/moi") return { membres: [] };
      const result = await chat.request(request);
      if (result !== undefined) return result;
      const jobs = await tasks.request(request);
      if (jobs !== undefined) return jobs;
      const projects = await activity?.(request);
      if (projects !== undefined) return projects;
      const preferences = await settings?.(request);
      if (preferences !== undefined) return preferences;
      throw Object.assign(new Error("This feature requires a Hermes integration."), { status: 501 });
    },
  };
}

function CockpitFrame({ profile }) {
  const frame = useRef(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const prefix = (window.__HERMES_BASE_PATH__ || "").replace(/^\/+|\/+$/g, "");
  const assets = (prefix ? "/" + prefix : "") + "/dashboard-plugins/";
  const scopePath = profile ? "@" + encodeURIComponent(profile) + "/" : "";
  const assetRoot = assets + scopePath + "hermes-qg/";
  const source = assetRoot + "frame/index.html#lanceur";
  const webapp = window.__HERMES_UI_SURFACE__ === "webapp";
  const manifest = webapp ? (profile ? "webapp-profile.json" : "webapp.json")
    : (profile ? "profile.json" : "manifest.json");
  useEffect(() => {
    if (!source || !frame.current) return undefined;
    const element = frame.current;
    const sizeFrame = () => {
      const top = Math.max(0, Math.ceil(element.getBoundingClientRect().top));
      const height = "max(16rem, calc(100dvh - " + (top + 12) + "px))";
      if (element.style.height !== height) element.style.height = height;
    };
    const layout = new ResizeObserver(sizeFrame);
    layout.observe(element.parentElement);
    window.addEventListener("resize", sizeFrame);
    sizeFrame();
    const key = name => "hermes-qg:" + encodeURIComponent(profile || "default") + ":" + name;
    const scope = {
      read(name, fallback) {
        try { return JSON.parse(localStorage.getItem(key(name))) ?? fallback; } catch { return fallback; }
      },
      write(name, value) {
        try { localStorage.setItem(key(name), JSON.stringify(value)); } catch { /* storage disabled */ }
      },
    };
    const host = createCockpitHost(profile, scope, id => {
      const target = new URL(element.src);
      target.hash = "lanceur/" + encodeURIComponent(id);
      element.contentWindow.location.hash = target.hash;
    });
    const pending = new Map();
    let connection;
    let timeout;
    const waitForFrame = () => {
      clearTimeout(timeout);
      timeout = setTimeout(() => setFailed(true), 8000);
    };
    const load = () => {
      waitForFrame();
      for (const request of pending.values()) request.abort();
      pending.clear();
      connection?.close();
      const channel = new MessageChannel();
      connection = channel.port1;
      connection.onmessage = async ({ data }) => {
        if (data?.type === "qg-ready") {
          clearTimeout(timeout);
          setFailed(false);
          return;
        }
        if (!data || typeof data !== "object") return;
        if (data.cancel) return pending.get(data.cancel)?.abort();
        if (!Number.isSafeInteger(data.id) || typeof data.path !== "string" || !data.path.startsWith("/api/")) return;
        const cancel = new AbortController();
        pending.set(data.id, cancel);
        let result;
        let status = 200;
        try {
          const body = data.body ? JSON.parse(data.body) : {};
          result = await host.request({ path: data.path, action: body?.action, body, signal: cancel.signal });
        } catch (error) {
          status = error.status >= 400 && error.status <= 599 ? error.status : 502;
          result = { ok: false, erreur: error.message || "Hermes is unavailable." };
        } finally {
          pending.delete(data.id);
        }
        if (!cancel.signal.aborted) channel.port1.postMessage({ id: data.id, status, result });
      };
      element.contentWindow.postMessage({ type: "qg-connect" }, window.location.origin, [channel.port2]);
    };
    element.addEventListener("load", load);
    const url = new URL(source, window.location.origin);
    if (profile) url.searchParams.set("profile", profile);
    waitForFrame();
    element.src = url.href;
    return () => {
      clearTimeout(timeout);
      element.removeEventListener("load", load);
      window.removeEventListener("resize", sizeFrame);
      layout.disconnect();
      connection?.close();
      for (const request of pending.values()) request.abort();
      host.close();
    };
  }, [source, profile, retry]);
  return h(SDK.React.Fragment, null,
    (webapp || !SDK.qgDesktop) && window.isSecureContext && h(QgInstall, { key: assetRoot, assetRoot, manifest }),
    failed && h("div", { className: "hqg-banner", role: "alert" },
    h("p", null, "This Hermes host can't load the H3 Deck files. Open H3 Deck in Hermes Dashboard."),
    h("button", { type: "button", onClick: () => { setFailed(false); setRetry(value => value + 1); } }, "Retry")),
    h("iframe", {
    ref: frame, hidden: failed, title: "H3 Deck", className: "hqg-cockpit-frame",
    allow: "microphone 'self'",
    sandbox: "allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads",
  }));
}
