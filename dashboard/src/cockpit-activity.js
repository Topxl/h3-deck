const QG_ACTIVITY_CANVAS = "/api/plugins/hermes-qg/canvas";
const QG_ACTIVITY_PROJECTS = "/api/plugins/hermes-qg/projects";
const QG_ACTIVITY_PLACEMENT = "place:suivi:";
const QG_ACTIVITY_PAGE_SIZE = 100;

function cockpitProjectSession(session) {
  return {
    id: session.id, titre: qgTitle(session), parent: session._branched_from || session.parent_session_id || "",
    branche: session.git_branch || "", modele: session.model || "",
    date: cockpitTimestamp(session.last_active || session.started_at),
    etat: session.turn_started_at ? "actif" : session.archived ? "archive" : session.ended_at ? "clos" : "ouvert",
  };
}

function cockpitProject(project) {
  return {
    id: project.key,
    nom: project.name,
    alias: [],
    cartes: [],
    signaux: {},
    repertoire: project.directory || "",
    url: project.url || "",
    objectif: project.objective || "",
    prochaine_etape: project.next_step || "",
    parent: project.parent_key || "",
    archive: Boolean(project.archived),
    conversations: project.sessions.filter(session => !session.archived).slice(0, 4)
      .map(session => ({ id: session.id, titre: qgTitle(session) })),
  };
}

function cockpitApplication(project) {
  if (!project.url) return [];
  try {
    const url = new URL(project.url);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return [];
    return [{ icone: project.key, nom: project.name, url: url.href, groupe: "Applications", ouverture_directe: true }];
  } catch {
    return [];
  }
}

function cockpitTimestamp(value) {
  const number = Number(value);
  if (Number.isFinite(number)) return number < 1e12 ? number : number / 1000;
  return Date.parse(value) / 1000 || 0;
}

function createCockpitActivity({ fetchJSON, getProjects, saveProject }) {
  let pendingProjects;
  let cachedProjects;
  let refreshed = 0;
  let projectRevision = 0;

  async function readHistory() {
    const sessions = new Map();
    for (let offset = 0; ; offset += QG_ACTIVITY_PAGE_SIZE) {
      const query = new URLSearchParams({ limit: QG_ACTIVITY_PAGE_SIZE, offset, order: "recent", archived: "include" });
      const page = await fetchJSON("/api/sessions?" + query);
      if (Object.keys(page.storage || {}).length) throw new Error("Hermes history is unavailable.");
      const rows = page.sessions || [];
      for (const session of rows) if (!sessions.has(session.id)) sessions.set(session.id, session);
      // Hermes may append pinned conversations to each page beyond its page size.
      if (Number.isFinite(page.total) ? offset + QG_ACTIVITY_PAGE_SIZE >= page.total : rows.length < QG_ACTIVITY_PAGE_SIZE) {
        return [...sessions.values()].sort((a, b) =>
          cockpitTimestamp(b.last_active || b.started_at) - cockpitTimestamp(a.last_active || a.started_at));
      }
    }
  }

  function projects() {
    if (getProjects) return Promise.resolve(getProjects());
    if (cachedProjects && Date.now() - refreshed < 10000) return Promise.resolve(cachedProjects);
    if (!pendingProjects) {
      const revision = projectRevision;
      pendingProjects = Promise.all([
        readHistory(),
        fetchJSON("/api/chat/workspaces"),
        fetchJSON(QG_ACTIVITY_PROJECTS),
      ]).then(([history, workspaces, annotations]) => qgProjects(
        history, workspaces || {},
        Object.fromEntries((annotations.projects || []).map(project => [project.key, project])),
        { includeArchived: true },
      )).then(rows => {
        if (revision === projectRevision) {
          cachedProjects = rows;
          refreshed = Date.now();
        }
        return rows;
      }).finally(() => { pendingProjects = undefined; });
    }
    return pendingProjects;
  }

  async function result(project, id, signal) {
    if (!project?.sessions.some(session => session.id === id)) return;
    const query = new URLSearchParams({ limit: 100, order: "latest", inline_images: "false" });
    const transcript = await fetchJSON("/api/sessions/" + encodeURIComponent(id) + "/messages?" + query, { signal });
    const messages = transcript.messages || [];
    // The transcript is in display order. A response from an older turn is not the current result.
    const lastPrompt = messages.findLastIndex(message => message.role === "user");
    const response = messages.slice(lastPrompt + 1).findLast(message =>
      message.role === "assistant" && !message.tool_calls?.length && chatText(message.content).trim());
    const text = response ? chatText(response.content) : "";
    return { texte: text.slice(0, 12000), tronque: text.length > 12000 || Boolean(response?.content_truncated) };
  }

  function patch(path, values) {
    return fetchJSON(path, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values),
    });
  }

  async function canvas() {
    const saved = await fetchJSON(QG_ACTIVITY_CANVAS);
    if (saved.tri != null) return saved;
    const order = (await projects())
      .filter(project => Number.isFinite(project.x) && Number.isFinite(project.y))
      .sort((a, b) => a.y - b.y || a.x - b.x || a.key.localeCompare(b.key))
      .map(project => project.key);
    if (!order.length) return saved;
    // Preserve the old reading order on the responsive grid. Its first cell is reserved for the drawer.
    const grid = Object.fromEntries(order.map((key, index) => ["grille:" + key, index + 1]));
    return patch(QG_ACTIVITY_CANVAS, { initial: { grilleUnique: true, ordreCartes: order, ...grid }, modifs: {} });
  }

  function loop({ tri }) {
    const placements = Object.entries(tri || {}).filter(([key, value]) =>
      key.startsWith(QG_ACTIVITY_PLACEMENT) && (value === "epingle" || value === "bas"));
    return { ok: true, boucle: {
      projets: Object.fromEntries(placements.map(([key, place]) => [key.slice(QG_ACTIVITY_PLACEMENT.length), { place }])),
      fiches: [], mesures: {}, regles: [], ecartees: [],
    } };
  }

  return async function activityRequest({ path, action, body = {}, signal }) {
    const url = new URL(path, "https://activity.invalid");
    if (url.origin !== "https://activity.invalid" || !["/api/cap", "/api/cockpit/cap"].includes(url.pathname)) return;
    const command = action || body.action || (url.searchParams.get("projet") === "activite" ? "lire_activite" : "");
    switch (command) {
      case "lire_accueil":
        return { micro_apps: (await projects()).flatMap(cockpitApplication) };
      case "lire_carte_projet":
        if (body.partie !== "accueil") return;
        return { carte: { projets: (await projects()).map(cockpitProject) } };
      case "lire_arbre_hermes": {
        const catalogue = await projects();
        const project = catalogue.find(item => item.key === body.projet);
        if (!project) throw Object.assign(new Error("Project not found in this profile."), { status: 404 });
        return {
          projet: cockpitProject(project),
          conversations: project.sessions.map(cockpitProjectSession),
          catalogue: catalogue.map(item => ({ id: item.key, nom: item.name, parent: item.parent_key || "" })),
        };
      }
      case "lire_resultat_hermes": {
        const project = (await projects()).find(item => item.key === body.projet);
        const evidence = typeof body.conversation === "string" && await result(project, body.conversation, signal);
        if (!evidence) throw Object.assign(new Error("Conversation not found in this project."), { status: 404 });
        return evidence;
      }
      case "lire_activite":
        return {
          observation: { travail: true, resultats: false },
          cartes: [],
          projets: (await projects()).map(project => ({
            ...cockpitProject(project),
            actifs: project.sessions.filter(session => session.turn_started_at).map(session => ({
              id: "hermes:" + session.id,
              conversation: session.id,
              projet: project.key,
              titre: qgTitle(session),
              topic: "Chat du QG",
              agent: "Hermes",
              modele: session.model || "",
              debut: cockpitTimestamp(session.turn_started_at),
            })),
            resultats: [],
          })),
        };
      case "lire_canevas":
        return canvas();
      case "regler_canevas":
        return patch(QG_ACTIVITY_CANVAS, { initial: body.initial, modifs: body.modifs });
      case "lire_boucle":
        return loop(await fetchJSON(QG_ACTIVITY_CANVAS));
      case "boucle_placer": {
        const { projet, place } = body;
        if (!["epingle", "bas", ""].includes(place) || !(await projects()).some(project => project.key === projet)) return;
        await canvas();
        const key = QG_ACTIVITY_PLACEMENT + projet;
        const change = place ? [crypto.randomUUID(), place] : [crypto.randomUUID()];
        return { ...loop(await patch(QG_ACTIVITY_CANVAS, { initial: {}, modifs: { [key]: change } })), message: "Layout saved" };
      }
      case "regler_projet": {
        const { projet, nom, url: destination } = body;
        const catalogue = await projects();
        if (!catalogue.some(item => item.key === projet)) return;
        const fields = {};
        if (typeof nom === "string" || nom === null) fields.name = nom;
        if (typeof destination === "string" || destination === null) fields.url = destination;
        if (typeof body.objectif === "string") fields.objective = body.objectif;
        if (typeof body.prochaine_etape === "string") fields.next_step = body.prochaine_etape;
        if (body.parent === null || catalogue.some(item => item.key === body.parent && item.key !== projet)) {
          fields.parent_key = body.parent;
        }
        if (!Object.keys(fields).length) return;
        const saved = saveProject ? await saveProject(projet, fields) : await patch(QG_ACTIVITY_PROJECTS, { key: projet, ...fields });
        projectRevision++;
        cachedProjects = undefined;
        return { projet: saved };
      }
    }
  };
}
