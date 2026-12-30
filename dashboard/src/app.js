const QG_PROJECTS_API = "/api/plugins/hermes-qg/projects";
const QG_SESSIONS_API = "/api/sessions?limit=100&order=recent";

function qgError(message) {
  if (!message) return "";
  return String(message).slice(0, 240);
}

function QgApp() {
  const profile = SDK.qgProfile?.() || new URLSearchParams(location.search).get("profile")
    || window.__HERMES_INITIAL_PROFILE__ || window.__HERMES_DASHBOARD_PROFILE__ || "";
  return h(CockpitFrame, { key: profile, profile });
}

function QgSupport({ onDismiss }) {
  return h("aside", {
    className: "hqg-banner hqg-support", "aria-label": "Support H3 Deck",
  },
    h("p", null, "Finding H3 Deck useful?"),
    h("div", { className: "hqg-support-actions" },
      h("a", {
        href: "https://github.com/Topxl/h3-deck", target: "_blank", rel: "noopener noreferrer",
        className: "hqg-button",
      }, h(QgIcon, { name: "spark", size: 16 }), "Star on GitHub"),
      h("a", {
        href: "https://github.com/Topxl", target: "_blank", rel: "noopener noreferrer",
        className: "hqg-button",
      }, "Follow @Topxl")),
    h(QgButton, { icon: "close", label: "Dismiss this invitation", onClick: onDismiss }));
}

function QgWorkspace({ profile }) {
  const path = (url) => profile ? url + (url.includes("?") ? "&" : "?")
    + "profile=" + encodeURIComponent(profile) : url;
  const getSessions = (offset = 0) => SDK.api?.getSessions
    ? SDK.api.getSessions(100, offset, profile || undefined, "recent")
    : SDK.fetchJSON(path(QG_SESSIONS_API + (offset ? "&offset=" + offset : "")));
  const [page, setPage] = useState(() => !SDK.qgDesktop && ["activity", "chat", "spend"].includes(location.hash.slice(1))
    ? location.hash.slice(1) : "activity");
  const [query, setQuery] = useState("");
  const [sessions, setSessions] = useState([]);
  const [workspaces, setWorkspaces] = useState({});
  const [annotations, setAnnotations] = useState({});
  const [selectedId, setSelectedId] = useState(null);
  const [workspace, setWorkspace] = useState("");
  const [newChatRequest, setNewChatRequest] = useState(0);
  const [chatOpened, setChatOpened] = useState(page === "chat");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [metadataError, setMetadataError] = useState("");
  const [total, setTotal] = useState(0);
  const [olderBusy, setOlderBusy] = useState(false);
  const [support, setSupport] = useState(() => qgLocal("support-dismissed", false) ? "dismissed" : "ready");
  const sessionCall = useRef(0);
  const projectWrites = useRef(new Map());
  const updateCount = useRef(0);
  const alive = useRef(false);
  const projects = useMemo(() => qgProjects(sessions, workspaces, annotations), [sessions, workspaces, annotations]);

  function showSupport() {
    setSupport(previous => previous === "ready" ? "visible" : previous);
  }
  function dismissSupport() {
    qgRemember("support-dismissed", true);
    setSupport("dismissed");
  }
  function navigate(next) {
    if (next !== page) showSupport();
    setPage(next);
    setQuery("");
    if (next === "chat") setChatOpened(true);
    if (!SDK.qgDesktop && location.hash.slice(1) !== next) history.replaceState(history.state, "", "#" + next);
  }
  function selectSession(id, directory = "", start = false) {
    if (start) setNewChatRequest(value => value + 1);
    setSelectedId(id);
    setWorkspace(typeof directory === "string" ? directory : "");
    if (page !== "chat") navigate("chat");
  }
  const reloadSessions = useCallback(async () => {
    const generation = ++sessionCall.current;
    try {
      const result = await getSessions();
      if (!alive.current || generation !== sessionCall.current) return;
      const rows = result.sessions || [];
      setSessions(previous => {
        if (previous.length <= 100) return rows;
        const newest = new Set(rows.map(row => row.id));
        return [...rows, ...previous.filter(row => !newest.has(row.id))].slice(0, result.total ?? Infinity);
      });
      setTotal(result.total || rows.length);
      setError("");
    } catch (failure) {
      if (alive.current && generation === sessionCall.current) setError(qgError(failure.message) || "Could not load sessions.");
    } finally {
      if (alive.current && generation === sessionCall.current) setLoading(false);
    }
  }, [profile]);
  async function older() {
    if (olderBusy) return;
    setOlderBusy(true);
    try {
      const result = await getSessions(sessions.length);
      if (!alive.current) return;
      setSessions(previous => {
        const seen = new Set(previous.map(row => row.id));
        return [...previous, ...(result.sessions || []).filter(row => !seen.has(row.id))];
      });
      setTotal(result.total || total);
      setError("");
    } catch (failure) {
      setError(qgError(failure.message) || "Could not load older conversations.");
    } finally {
      setOlderBusy(false);
    }
  }
  const readProjects = useCallback(async () => {
    const changes = updateCount.current;
    try {
      const result = await SDK.fetchJSON(path(QG_PROJECTS_API));
      if (alive.current && updateCount.current === changes) {
        setAnnotations(Object.fromEntries((result.projects || []).map(project => [project.key, project])));
        setMetadataError("");
      }
    } catch {
      if (alive.current) {
        setMetadataError("Project settings are unavailable.");
      }
    }
  }, [profile]);
  useEffect(() => {
    alive.current = true;
    reloadSessions();
    const timer = setInterval(() => { if (!document.hidden) reloadSessions(); }, 15000);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, [reloadSessions]);
  useEffect(() => {
    let current = true;
    setAnnotations({});
    readProjects();
    const work = SDK.api?.getChatWorkspaces
      ? SDK.api.getChatWorkspaces(profile || undefined) : SDK.fetchJSON(path("/api/chat/workspaces"));
    work.then(result => {
      if (current) setWorkspaces(result);
    }).catch(() => { if (current) setWorkspaces({}); });
    return () => { current = false; };
  }, [profile, readProjects]);

  function save(key, fields) {
    const queueKey = key;
    const pending = projectWrites.current.get(queueKey) || Promise.resolve();
    updateCount.current++;
    const request = pending.catch(() => {}).then(async () => {
      if (!alive.current) throw new Error("Project view closed");
      const row = await SDK.fetchJSON(path(QG_PROJECTS_API), {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, ...fields }),
      });
      updateCount.current++;
      if (alive.current) setAnnotations(previous => ({ ...previous, [row.key]: row }));
      return row;
    });
    projectWrites.current.set(queueKey, request);
    function release() {
      if (projectWrites.current.get(queueKey) === request) projectWrites.current.delete(queueKey);
    }
    request.then(release, release);
    return request;
  }
  const links = [
    ["activity", "activity", "Activity"],
    ["chat", "chat", "Chat"],
    ["spend", "spend", "Spending"],
  ];
  return h("div", { className: "hermes-qg" },
    h("header", { className: "hqg-header" },
      h("button", { type: "button", className: "hqg-brand", "aria-label": "H3 Deck", onClick: () => navigate("activity") },
        h("span", { className: "hqg-brand-mark" }, h(QgIcon, { name: "apps", size: 17 })),
        h("span", null, "H3 Deck")),
      h("nav", { className: "hqg-nav", "aria-label": "H3 Deck" },
        ...links.map(([key, icon, label]) => h("button", {
          type: "button", className: "hqg-nav-link", key, onClick: () => navigate(key),
          "aria-current": page === key ? "page" : undefined,
        }, h(QgIcon, { name: icon }), h("span", null, label)))),
      page !== "spend" && h("label", { className: "hqg-search" },
        h(QgIcon, { name: "search", size: 18 }),
        h("input", {
          value: query, type: "search",
          placeholder: page === "chat" ? "Find a chat" : "Find a project",
          "aria-label": page === "chat" ? "Find a chat" : "Find a project",
          onChange: event => setQuery(event.target.value),
        }))),
    h("div", { className: "hqg-content" },
      error && page !== "spend" && h("div", { className: "hqg-banner", role: "alert" },
        h("span", null, "Hermes sessions unavailable."),
        h(QgButton, { text: "Retry", onClick: reloadSessions })),
      metadataError && page === "activity" && h("div", { className: "hqg-banner", role: "status" },
        h("span", null, metadataError), h(QgButton, { text: "Retry", onClick: readProjects })),
      page === "activity" && h(ActivityView, {
        key: profile, projects, recent: sessions, query, openChat: selectSession, save, profile, loading, onExplore: showSupport,
      }),
      chatOpened && h("div", { hidden: page !== "chat", className: "hqg-chat-host" },
        h(ChatView, { key: profile, profile, sessions, selectedId, selectSession, reloadSessions,
          query: page === "chat" ? query : "", workspace, newChatRequest })),
      page === "spend" && h(UsageView, { profile }),
      page !== "spend" && !query && sessions.length < total && h("div", { className: "hqg-older" },
        h(QgButton, {
          icon: "clock", text: olderBusy ? "Loading…" : "Load older chats",
          disabled: olderBusy, onClick: older,
        })),
      page === "activity" && support === "visible" && h(QgSupport, { onDismiss: dismissSupport })));
}
