function qgProjects(sessions, workspaces, annotations, { includeArchived = false } = {}) {
  const projects = new Map();
  const paths = [];
  const normalize = path => {
    const result = path.replace(/\\/g, "/").replace(/\/+$/, "");
    return /^[A-Za-z]:/.test(result) ? result.toLowerCase() : result;
  };
  const rootKey = path => "root:" + normalize(path);
  function add(key, name, directory = "") {
    if (!projects.has(key)) {
      projects.set(key, { key, name, directory, sessions: [], open: 0, recent: 0, ...annotations[key] });
      const item = projects.get(key);
      item.name = item.name || name;
    }
    return projects.get(key);
  }
  function assignPath(path, project) {
    if (path) paths.push([normalize(path), project]);
  }
  const workspaceProjects = [...(workspaces.projects || [])].sort((a, b) => Number(!!a.archived) - Number(!!b.archived));
  for (const workspace of workspaceProjects) {
    if (workspace.archived && !includeArchived) continue;
    const dir = workspace.primary_path || workspace.folders?.[0]?.path;
    const key = dir ? rootKey(dir) : "custom:workspace:" + workspace.id;
    const exists = projects.has(key);
    const item = add(key, workspace.name, dir);
    if (!exists) item.archived = Boolean(workspace.archived);
    assignPath(dir, item);
    for (const folder of workspace.folders || []) assignPath(folder.path, item);
  }
  for (const repo of workspaces.repos || []) {
    if (!repo.root || paths.some(([path]) => path === normalize(repo.root))) continue;
    assignPath(repo.root, add(rootKey(repo.root), repo.label || qgBasename(repo.root), repo.root));
  }
  paths.sort((left, right) => right[0].length - left[0].length);
  for (const session of sessions) {
    const directory = session.git_repo_root || session.cwd || "";
    const location = normalize(directory);
    const match = paths.find(([path]) => location === path || location.startsWith(path + "/"));
    const projectPath = directory && directory !== workspaces.home ? directory : "";
    const project = match?.[1] || (projectPath
      ? add(rootKey(projectPath), qgBasename(projectPath), projectPath)
      : add("unassigned", "General"));
    project.sessions.push(session);
    project.open += Number(Boolean(session.turn_started_at));
    project.recent = Math.max(project.recent, session.last_active || session.started_at || 0);
  }
  const parents = new Set(Object.values(annotations).map(item => item.parent_key).filter(Boolean));
  for (const [key, item] of Object.entries(annotations)) {
    if (!projects.has(key) && (item.name || item.url || item.objective || item.next_step || item.parent_key || parents.has(key))) {
      const directory = key.startsWith("root:") ? key.slice(5) : "";
      add(key, item.name || qgBasename(directory) || "General", directory);
    }
  }
  for (const key of parents) {
    if (projects.has(key)) continue;
    const directory = key.startsWith("root:") ? key.slice(5) : "";
    if (directory) add(key, qgBasename(directory), directory);
  }
  return [...projects.values()].sort((a, b) =>
    b.open - a.open || b.recent - a.recent || a.name.localeCompare(b.name));
}

function qgBasename(path) {
  return path.split(/[\\/]/).filter(Boolean).at(-1)?.replace(/[-_]/g, " ") || path;
}

function ProjectMark({ project, size = 24 }) {
  const label = project.name.toLowerCase();
  const icon = /learn|wiki|note|docs|book|livre/.test(label) ? "book"
    : /studio|design|media|audio|video/.test(label) ? "spark"
    : /lab|api|code|dev|sdk/.test(label) ? "code" : project.url ? "globe" : "folder";
  const tone = [...project.key.replace(/^\w+:/, "")].reduce((value, letter) =>
    (value * 31 + letter.codePointAt(0)) % 6, 0);
  return h("span", { className: "hqg-project-mark", "data-tone": tone },
    h(QgIcon, { name: icon, size }));
}

function ProjectDetails({ project, close, save, openChat }) {
  const detail = useRef(null);
  useEffect(() => {
    const panel = detail.current;
    if (panel?.parentElement.clientWidth <= 760) {
      panel.focus({ preventScroll: true });
      panel.scrollIntoView({ block: "nearest" });
    }
  }, []);
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(project.name);
  const [url, setUrl] = useState(project.url || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const before = useRef({});
  const validUrl = qgUrl(project.url);
  function toggleEdit() {
    if (!edit) {
      before.current = { name: project.name, url: project.url || "" };
      setName(before.current.name);
      setUrl(before.current.url);
      setError("");
    }
    setEdit(!edit);
  }
  async function submit(event) {
    event.preventDefault();
    setError("");
    if (url.trim() && !qgUrl(url.trim())) {
      setError("Give this app an HTTP or HTTPS address.");
      return;
    }
    setBusy(true);
    try {
      const patch = {};
      if (name.trim() !== before.current.name) patch.name = name.trim();
      if (url.trim() !== before.current.url) patch.url = url.trim() ? qgUrl(url.trim()) : null;
      if (Object.keys(patch).length) await save(project.key, patch);
      setEdit(false);
    } catch {
      setError("Could not save this project. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return h("aside", {
    className: "hqg-project-detail", ref: detail, tabIndex: -1,
    "aria-label": project.name,
    onKeyDown: event => { if (event.key === "Escape") close(); },
  },
  h("div", { className: "hqg-detail-head" },
    h(ProjectMark, { project }),
    h("h2", null, project.name),
    h(QgButton, { icon: "close", label: "Close project", onClick: close })),
  h("div", { className: "hqg-project-actions" },
    validUrl && h("a", { href: validUrl, target: "_blank", rel: "noopener noreferrer", className: "hqg-button hqg-primary" },
      h(QgIcon, { name: "link" }), "Open app"),
    h(QgButton, {
      icon: "chat", text: "New chat", className: validUrl ? "" : "hqg-primary",
      onClick: () => openChat(null, project.directory, true),
    }),
    h(QgButton, { icon: "edit", label: "Edit project", onClick: toggleEdit })),
  edit && h("form", { className: "hqg-project-form", onSubmit: submit },
    h("label", null, "Name", h("input", {
      required: true, maxLength: 100, value: name, onChange: event => setName(event.target.value),
    })),
    h("label", null, "App URL", h("input", {
      type: "url", maxLength: 2048, placeholder: "https://", value: url,
      onChange: event => setUrl(event.target.value),
    })),
    error && h("p", { role: "alert" }, error),
    h("button", { className: "hqg-button", disabled: busy }, "Save")),
  h("div", { className: "hqg-project-threads" },
    h("h3", null, "Conversations"),
    project.sessions.length === 0 && h("p", { className: "hqg-muted" },
      "Start a conversation for this project."),
    ...project.sessions.map(session =>
      h("button", { type: "button", key: session.id, onClick: () => openChat(session.id) },
        h("span", { className: session.turn_started_at ? "hqg-live-dot" : "hqg-thread-dot", "aria-hidden": "true" }),
        h("span", { className: "hqg-thread-title" }, qgTitle(session)),
        h("span", { className: "hqg-muted" }, qgDate(session.last_active || session.started_at)),
        h(QgIcon, { name: "arrow", size: 15 })))));
}

const CANVAS_STEP_X = 337;
const CANVAS_STEP_Y = 192;
const CANVAS_WIDTH = 278;
const CANVAS_HEIGHT = 143;
function canvasPositions(projects, remembered) {
  const positions = new Map();
  const unplaced = [];
  const taken = point => [...positions.values()].some(other =>
    Math.abs(other.x - point.x) < CANVAS_WIDTH + 13 && Math.abs(other.y - point.y) < CANVAS_HEIGHT + 13);
  const ordered = [...projects].sort((a, b) => a.key.localeCompare(b.key));
  for (const project of ordered) {
    if (Number.isFinite(project.x) && Number.isFinite(project.y)) {
      positions.set(project.key, { x: project.x, y: project.y });
    } else {
      unplaced.push(project);
    }
  }
  const generated = {};
  let slot = 0;
  for (const project of unplaced) {
    let point = remembered[project.key];
    if (!point || taken(point)) {
      do {
        point = { x: 34 + (slot % 3) * CANVAS_STEP_X, y: 34 + Math.floor(slot / 3) * CANVAS_STEP_Y };
        slot++;
      } while (taken(point));
    }
    positions.set(project.key, point);
    generated[project.key] = point;
  }
  return { positions, generated };
}
function canvasScale(scale) {
  return Math.max(0.12, Math.min(2.5, scale));
}

function ProjectCanvas({ projects, allProjects, pick, move, picked, layoutKey }) {
  const viewport = useRef(null);
  const saved = qgLocal(layoutKey, null);
  const [view, setView] = useState(() => saved || { x: 0, y: 0, scale: 1 });
  const viewNow = useRef(view);
  const contacts = useRef(new Map());
  const [moving, setMoving] = useState(null);
  const movingNow = useRef(null);
  const card = useRef(null);
  const initialFit = useRef(Boolean(saved));
  const remembered = useRef(qgLocal(layoutKey + ":cards", {}));
  const layout = useMemo(() => canvasPositions(allProjects, remembered.current), [allProjects]);
  const positions = projects.map(project => layout.positions.get(project.key));
  useEffect(() => {
    remembered.current = layout.generated;
    qgRemember(layoutKey + ":cards", layout.generated);
  }, [layout, layoutKey]);

  function update(next) {
    viewNow.current = next;
    setView(next);
  }
  function zoomAt(x, y, zoom) {
    const current = viewNow.current;
    const scale = canvasScale(zoom);
    const ratio = scale / current.scale;
    update({ x: x - (x - current.x) * ratio, y: y - (y - current.y) * ratio, scale });
  }
  function zoomBy(ratio) {
    const bounds = viewport.current.getBoundingClientRect();
    zoomAt(bounds.width / 2, bounds.height / 2, viewNow.current.scale * ratio);
  }
  function fit() {
    if (!positions.length || !viewport.current) return;
    const { width, height } = viewport.current.getBoundingClientRect();
    const left = Math.min(...positions.map(point => point.x)) - 21;
    const top = Math.min(...positions.map(point => point.y)) - 21;
    const extentX = Math.max(...positions.map(point => point.x)) + CANVAS_WIDTH + 21 - left;
    const extentY = Math.max(...positions.map(point => point.y)) + CANVAS_HEIGHT + 21 - top;
    const scale = canvasScale(Math.min(1, width / extentX, height / extentY));
    update({ x: (width - extentX * scale) / 2 - left * scale, y: (height - extentY * scale) / 2 - top * scale, scale });
  }
  useEffect(() => {
    if (!initialFit.current && projects.length) {
      initialFit.current = true;
      // Start near the first card on narrow screens where fitting every project makes text tiny.
      if (viewport.current?.clientWidth >= 640) fit();
    }
  }, [projects.length]);
  useEffect(() => {
    const timeout = setTimeout(() => qgRemember(layoutKey, view), 120);
    return () => clearTimeout(timeout);
  }, [layoutKey, view]);
  useEffect(() => {
    const target = viewport.current;
    function wheel(event) {
      event.preventDefault();
      const current = viewNow.current;
      if (event.ctrlKey || event.metaKey || event.altKey) {
        const rect = target.getBoundingClientRect();
        zoomAt(event.clientX - rect.left, event.clientY - rect.top, current.scale * Math.exp(-event.deltaY * 0.008));
      } else {
        update({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY });
      }
    }
    target.addEventListener("wheel", wheel, { passive: false });
    return () => target.removeEventListener("wheel", wheel);
  }, []);
  function pointerStart(event) {
    if (event.button !== 0 || event.target.closest("button")) return;
    const point = { x: event.clientX, y: event.clientY };
    contacts.current.set(event.pointerId, point);
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event) {
    const previous = contacts.current.get(event.pointerId);
    if (!previous) return;
    const other = [...contacts.current].find(([id]) => id !== event.pointerId)?.[1];
    const current = { x: event.clientX, y: event.clientY };
    contacts.current.set(event.pointerId, current);
    if (other) {
      const bounds = viewport.current.getBoundingClientRect();
      const from = Math.hypot(other.x - previous.x, other.y - previous.y);
      const to = Math.hypot(other.x - current.x, other.y - current.y);
      if (from > 0) {
        zoomAt((current.x + other.x) / 2 - bounds.left, (current.y + other.y) / 2 - bounds.top,
          viewNow.current.scale * to / from);
      }
    }
    const camera = viewNow.current;
    const factor = other ? 0.5 : 1;
    update({ ...camera, x: camera.x + (current.x - previous.x) * factor,
      y: camera.y + (current.y - previous.y) * factor });
  }
  function pointerStop(event) {
    contacts.current.delete(event.pointerId);
  }
  function startCard(event, project, point) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    card.current = { key: project.key, point, x: event.clientX, y: event.clientY };
  }
  function moveCard(event) {
    const current = card.current;
    if (!current) return;
    movingNow.current = {
      key: current.key,
      x: Math.round(current.point.x + (event.clientX - current.x) / viewNow.current.scale),
      y: Math.round(current.point.y + (event.clientY - current.y) / viewNow.current.scale),
    };
    setMoving(movingNow.current);
  }
  function endCard(event) {
    const position = movingNow.current;
    card.current = null;
    movingNow.current = null;
    if (position && event.type !== "pointercancel") move(position.key, { x: position.x, y: position.y });
    setMoving(null);
  }
  function keyboard(event) {
    if (event.target !== viewport.current) return;
    const current = viewNow.current;
    const deltas = { ArrowLeft: [55, 0], ArrowRight: [-55, 0], ArrowUp: [0, 55], ArrowDown: [0, -55] };
    if (deltas[event.key]) {
      event.preventDefault();
      const [x, y] = deltas[event.key];
      update({ ...current, x: current.x + x, y: current.y + y });
    } else if (["+", "=", "-"].includes(event.key)) {
      event.preventDefault();
      zoomBy(event.key === "-" ? 1 / 1.2 : 1.2);
    }
  }
  return h("div", { className: "hqg-canvas-frame" },
    h("div", {
      ref: viewport, className: "hqg-canvas", tabIndex: 0,
      "aria-label": "Projects canvas",
      onPointerDown: pointerStart, onPointerMove: pointerMove,
      onPointerUp: pointerStop, onPointerCancel: pointerStop, onLostPointerCapture: pointerStop,
      onKeyDown: keyboard,
      style: { backgroundPosition: view.x + "px " + view.y + "px",
        backgroundSize: Math.max(10, view.scale * 24) + "px " + Math.max(10, view.scale * 24) + "px" },
    },
    h("div", { className: "hqg-canvas-world",
      style: { transform: "translate(" + view.x + "px," + view.y + "px) scale(" + view.scale + ")" } },
    ...projects.map((project, index) => {
      const point = moving?.key === project.key ? moving : positions[index];
      return h("article", {
        key: project.key, className: "hqg-canvas-card",
        "data-picked": project.key === picked,
        style: { left: point.x, top: point.y, width: CANVAS_WIDTH, minHeight: CANVAS_HEIGHT },
      },
      h(QgButton, { className: "hqg-drag-handle", icon: "grip",
        label: ("Move " + project.name),
        onPointerDown: event => startCard(event, project, point),
        onPointerMove: moveCard, onPointerUp: endCard, onPointerCancel: endCard,
        onKeyDown: event => {
          const delta = { ArrowLeft: [-21, 0], ArrowRight: [21, 0], ArrowUp: [0, -21], ArrowDown: [0, 21] }[event.key];
          if (!delta) return;
          event.preventDefault();
          move(project.key, { x: point.x + delta[0], y: point.y + delta[1] });
        },
      }),
      h("button", { type: "button", className: "hqg-card-open", onClick: event => pick(project.key, event.currentTarget) },
        h(ProjectMark, { project, size: 22 }),
        h("strong", null, project.name),
        h("span", { className: "hqg-card-meta" },
          project.open > 0 && h("span", { className: "hqg-live-dot", "aria-label": "Working" }),
          `${project.sessions.length} ${project.sessions.length === 1 ? "chat" : "chats"}`,
          project.recent > 0 && h("span", null, qgDate(project.recent)))));
    }))),
    h("div", { className: "hqg-canvas-controls" },
      h(QgButton, { icon: "minus", label: "Zoom out", onClick: () => zoomBy(1 / 1.2) }),
      h("output", null, Math.round(view.scale * 100) + "%"),
      h(QgButton, { icon: "plus", label: "Zoom in", onClick: () => zoomBy(1.2) }),
      h(QgButton, { icon: "target", label: "Fit projects", onClick: fit })));
}

function ActivityView({ projects, recent, query, openChat, save, profile, loading, onExplore }) {
  const layoutKey = "canvas:" + (profile || "default");
  const [mode, setMode] = useState(() => qgLocal("activity-mode", "apps"));
  const [picked, setPicked] = useState(null);
  const opener = useRef(null);
  const [positionEdits, setPositionEdits] = useState({});
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const search = query.trim().toLocaleLowerCase();
  const arranged = projects.map(project => ({ ...project, ...positionEdits[project.key] }));
  const shown = search ? arranged.filter(project =>
    project.name.toLocaleLowerCase().includes(search) ||
    project.sessions.some(session => qgTitle(session).toLocaleLowerCase().includes(search))) : arranged;
  const project = arranged.find(item => item.key === picked);

  function changeMode(next) {
    qgRemember("activity-mode", next);
    setMode(next);
    if (next !== mode) onExplore();
  }
  function pick(key, element) {
    opener.current = element;
    setPicked(previous => previous === key ? null : key);
    setAdding(false);
    onExplore();
  }
  async function move(key, position) {
    setNotice("");
    setPositionEdits(previous => ({ ...previous, [key]: position }));
    try {
      await save(key, position);
    } catch {
      setNotice("Could not save the card position.");
    } finally {
      setPositionEdits(previous => {
        if (previous[key] !== position) return previous;
        const next = { ...previous };
        delete next[key];
        return next;
      });
    }
  }
  async function create(event) {
    event.preventDefault();
    const name = newName.trim();
    if (!name || busy) return;
    setBusy(true);
    const key = "custom:" + (globalThis.crypto.randomUUID?.() || Date.now() + "-" + Math.random().toString(36).slice(2));
    try {
      await save(key, { name });
      setPicked(key);
      setAdding(false);
      setNewName("");
    } catch {
      setNotice("Could not add the project.");
    } finally {
      setBusy(false);
    }
  }
  return h("section", { className: "hqg-activity", "aria-label": "Activity" },
    h("div", { className: "hqg-activity-bar" },
      h("div", null,
        h("h1", null, "Activity"),
        h("p", { className: "hqg-muted" }, (projects.length + " projects"))),
      h("div", { className: "hqg-activity-tools" },
        h("div", { className: "hqg-segments", role: "group", "aria-label": "Layout" },
          h(QgButton, { icon: "apps", label: "Phone layout", "aria-pressed": mode === "apps", onClick: () => changeMode("apps") }),
          h(QgButton, { icon: "canvas", label: "Canvas", "aria-pressed": mode === "canvas", onClick: () => changeMode("canvas") })),
        h(QgButton, { icon: "plus", label: "Add project", onClick: () => setAdding(!adding) }))),
    notice && h("p", { className: "hqg-error", role: "alert" }, notice),
    adding && h("form", { className: "hqg-add", onSubmit: create },
      h("label", null, "Project name",
        h("input", { required: true, autoFocus: true, maxLength: 100, value: newName,
          onChange: event => setNewName(event.target.value) })),
      h("button", { className: "hqg-button hqg-primary", disabled: busy }, "Add"),
      h(QgButton, { icon: "close", label: "Cancel", onClick: () => setAdding(false) })),
    h("div", { className: "hqg-activity-layout", "data-detail": Boolean(project) },
      h("div", { className: "hqg-activity-main" },
        loading && h("div", { className: "hqg-skeleton", role: "status", "aria-label": "Loading projects" }),
        !loading && !shown.length && h("div", { className: "hqg-empty" },
          h(QgIcon, { name: search ? "search" : "folder", size: 29 }),
          h("h2", null, search ? "No matching projects" : "Your projects start here"),
          !search && h("p", null, "Open a Hermes conversation or add a project to your home screen."),
          !search && h(QgButton, { icon: "plus", text: "Add project", onClick: () => setAdding(true) })),
        shown.length > 0 && mode === "canvas" && h(ProjectCanvas, {
          key: layoutKey, projects: shown, allProjects: arranged, pick, move, picked, layoutKey,
        }),
        shown.length > 0 && mode === "apps" &&
          h("div", { className: "hqg-phone-layout" },
            h("section", { className: "hqg-phone" },
              h("div", { className: "hqg-phone-head" },
                h("h2", null, "Projects"),
                h("span", null, shown.length)),
              h("div", { className: "hqg-app-grid" },
                ...shown.map(item => h("button", {
                  key: item.key, type: "button", className: "hqg-app-tile", title: item.name,
                  "aria-pressed": picked === item.key, onClick: event => pick(item.key, event.currentTarget),
                }, h(ProjectMark, { project: item, size: 26 }),
                item.open > 0 && h("span", { className: "hqg-app-live", "aria-label": "Working" }),
                h("span", { className: "hqg-app-name" }, item.name))))),
            recent.length > 0 && !search && h("section", { className: "hqg-recent" },
              h("h2", null, "Recent work"),
              ...recent.slice(0, 6).map(session => h("button", {
                key: session.id, type: "button", className: "hqg-recent-row", onClick: () => openChat(session.id),
              },
              h(QgIcon, { name: session.turn_started_at ? "activity" : "chat", size: 19 }),
              h("span", null, h("strong", null, qgTitle(session)),
                h("small", null, session.git_repo_root || session.cwd ? qgBasename(session.git_repo_root || session.cwd)
                  : "General")),
              h(QgIcon, { name: "arrow", size: 15 })))))),
      project && h(ProjectDetails, { key: project.key, project, close: () => { setPicked(null); opener.current?.focus({ preventScroll: true }); }, save, openChat })));
}
