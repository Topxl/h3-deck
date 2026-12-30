/* Translate Hermes conversations and live turns to the QG chat wire format. */
function createCockpitChat({ profile, fetchJSON, storage, onComplete }) {
  const route = profile ? { profile } : {};
  const sessions = new Map();
  const completeMetadata = new Set();
  const turns = new Map();
  const sending = new Map();
  const pages = new Map();
  const restoring = new Map();
  const reconnect = new Set();
  const snapshots = new Map();
  const openedAt = new Map();
  const approvalLabels = { once: "Allow once", session: "Allow for this conversation",
    always: "Always allow", deny: "Deny" };
  const busy = snapshot => snapshot.running || snapshot.inflight?.streaming || snapshot.pending_approval
    || snapshot.open_requests?.length || ["starting", "streaming", "working", "waiting", "resuming"].includes(snapshot.status);
  const turnMessage = (id, role, texte, debut, etat = "fini") => ({
    id, role, texte, debut, etat, ajouts: [], images: [], attachments: [], suites: [], blocs: [], fichiers: 0,
  });
  let rpc;
  let localRevision = 0;
  let catalog;
  let catalogExpires = 0;
  let projectWorkspaces = {};
  let projectAnnotations = {};
  let loadingProjectMetadata;
  const notes = Object.assign(Object.create(null), storage.read("threads", {}));
  const receipts = new Map(storage.read("receipts", []));
  const timestamp = value => typeof value === "number" ? value : Date.parse(value || "") / 1000 || 0;
  const threadPath = id => "/api/sessions/" + encodeURIComponent(id);
  const update = (path, body) => fetchJSON(path, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const pluginPost = (endpoint, body, signal) => fetchJSON("/api/plugins/hermes-qg/" + endpoint, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
  });
  function persistAttachments(turn, rowId) {
    if (Number.isSafeInteger(rowId) && rowId > 0) turn.rowId ||= rowId;
    if (!turn.rowId || !turn.media?.length) return;
    turn.mediaWrite ||= pluginPost("chat-media-messages", { session: turn.id, row_id: turn.rowId,
      attachments: turn.media,
    }).catch(() => { turn.mediaWrite = undefined; });
    return turn.mediaWrite;
  }
  const replyMetadata = response => {
    const match = /(?:^|\n)```qg\s*\n([\s\S]*?)\n```\s*$/.exec(response.texte);
    if (!match) return;
    try {
      const data = JSON.parse(match[1]);
      if (!data || typeof data !== "object" || Array.isArray(data)) return;
      response.texte = response.texte.slice(0, match.index).trimEnd();
      response.suites = Array.isArray(data.suites) ? data.suites
        .filter(value => typeof value === "string" && value.trim()).slice(0, 3).map(value => value.trim().slice(0, 240)) : [];
      const question = data.question;
      if (typeof question?.texte === "string" && Array.isArray(question.choix)) {
        response.question = { texte: question.texte,
          choix: question.choix.filter(value => typeof value === "string").slice(0, 4) };
      }
    } catch { /* A malformed block remains readable as part of the reply. */ }
  };
  const stopTurn = (turn, error) => {
    turn.response.etat = error ? "erreur" : "fini";
    turn.response.erreur = error || "";
    turn.response.fin = Date.now() / 1000;
    delete turn.response.question;
    turn.interaction = null;
    replyMetadata(turn.response);
    turn.revision = ++localRevision;
  };
  const findTurn = event => [...turns.values()].find(turn => turn.runtime &&
    [turn.runtime, turn.id].includes(event.session_id));
  function approval(turn, data) {
    if (!data?.request_id) return;
    const choices = (data.choices || ["once", "deny"]).filter(value => Object.hasOwn(approvalLabels, value));
    turn.interaction = { kind: "approval", id: data.request_id, choices };
    turn.response.fil = turn.id;
    turn.response.question = { native: true, id: data.request_id,
      texte: [data.description || "Hermes needs your permission.", data.command].filter(Boolean).join("\n"),
      choix: choices.map(value => approvalLabels[value]) };
  }
  function clarification(turn, id, params) {
    const questions = params?.questions;
    if (!id || !Array.isArray(questions)) return;
    const question = questions.find(row => row.qid && !turn.answered?.has(row.qid));
    if (!question) return;
    const choices = (question.choices || []).filter(choice => typeof choice === "string");
    turn.interaction = { kind: "clarify", id, params, question, choices };
    turn.response.question = { native: true, id: id + ":" + question.qid, texte: question.question,
      choix: choices, libre: true, multiple: Boolean(question.multi_select) };
  }
  function toolEvent(turn, type, data) {
    if (!data.name) return;
    const key = data.tool_id || data.name;
    turn.tools ||= new Map();
    const previous = turn.tools.get(key);
    const quoi = data.preview || data.context || previous?.quoi || "";
    const format = value => typeof value === "string" ? value : value == null ? "" : JSON.stringify(value, null, 2);
    const sortie = type === "tool.complete" ? [data.result_text || data.result, data.inline_diff]
      .map(format).filter(Boolean).join("\n\n").slice(0, 24_000) : "";
    turn.tools.set(key, { t: "outil", nom: data.name, g: data.name === "terminal" ? "commande" : "autre",
      quoi: format(quoi).slice(0, 350), sortie, v: localRevision + 1,
      etat: type === "tool.complete" ? "ok" : "en_cours" });
  }
  function renderTools(turn) {
    const tools = [...(turn.tools?.values() || [])];
    turn.response.blocs = tools.map((tool, index) => [index, tool]);
    if (tools.length && turn.response.texte) {
      turn.response.blocs.push([tools.length, { t: "texte", x: turn.response.texte, v: localRevision + 1 }]);
    }
  }
  function receive(event) {
    const turn = findTurn(event);
    if (!turn || turn.response.fin) return;
    const p = event.payload || {};
    if (event.type === "message.delta") {
      turn.response.texte += p.text || "";
    } else if (event.type === "message.complete") {
      turn.response.texte = chatText(p.text) || turn.response.texte;
      turn.finalRowId = p.persisted_turn?.final_assistant_row_id;
      void persistAttachments(turn, p.persisted_turn?.user_row_id);
      stopTurn(turn, p.error || p.failure_reason || (p.status === "error" ? "Hermes interrupted the reply." : ""));
      if (p.status === "interrupted" || p.status === "cancelled") turn.response.etat = "arrete";
      if (turn.request.client && turn.response.etat === "fini" && turn.response.texte.trim()) {
        onComplete?.({ id: turn.id, title: entry(turn.id).titre });
      }
    } else if (event.type === "tool.start" || event.type === "tool.complete") {
      toolEvent(turn, event.type, p);
    } else if (event.type === "approval") {
      approval(turn, p);
    } else if (event.type === "clarify") {
      clarification(turn, event.request_id, p);
    } else if (event.type === "approval.cancelled") {
      delete turn.response.question;
      turn.interaction = null;
    } else if (event.type === "error"  || event.type === "session.reclaimed") {
      stopTurn(turn, p.message || "The Hermes session was interrupted.");
    } else {
      return;
    }
    renderTools(turn);
    turn.revision = ++localRevision;
  }
  function gateway() {
    if (!rpc) rpc = chatRpc(profile, receive, () => {
      rpc?.close();
      rpc = undefined;
      for (const turn of turns.values()) {
        if (!turn.response.fin) reconnect.add(turn.id);
      }
    });
    return rpc;
  }
  async function models() {
    if (!catalog || Date.now() >= catalogExpires) {
      catalogExpires = Date.now() + 30_000;
      catalog = Promise.all([
        fetchJSON("/api/model/info").catch(() => ({})), fetchJSON("/api/model/options").catch(() => ({})),
      ]).then(([info, options]) => {
        const main = info.model || info.default_model || options.model || "";
        const choices = new Map();
        for (const provider of options.providers || []) {
          if (provider.authenticated === false || !/^[a-z0-9][a-z0-9_.:-]*$/i.test(provider.slug || "")) continue;
          for (const id of provider.models || []) {
            if (typeof id === "string" && /^[a-z0-9_./:@+-]+$/i.test(id) && !id.startsWith("-")) {
              const key = provider.slug + ":" + id;
              choices.set(key, { id: key, nom: id + " · " + (provider.label || provider.name || provider.slug),
                moteur: "hermes", provider: provider.slug, model: id });
            }
          }
        }
        return { main, choices, models: [{ id: "Hermès", nom: main || "Hermes", moteur: "hermes" },
          ...choices.values()] };
      });
    }
    return catalog;
  }
  function projectMetadata() {
    if (!loadingProjectMetadata) {
      loadingProjectMetadata = Promise.all([
        fetchJSON("/api/chat/workspaces").then(workspaces => { projectWorkspaces = workspaces; }).catch(() => {}),
        fetchJSON("/api/plugins/hermes-qg/projects").then(data => {
          projectAnnotations = Object.fromEntries((data.projects || []).map(project => [project.key, project]));
        }).catch(() => {}),
      ]).finally(() => { loadingProjectMetadata = undefined; });
    }
    return loadingProjectMetadata;
  }
  function projectsFor(ids) {
    const rows = [...ids].map(id => {
      const row = sessions.get(id);
      return { ...row, id, cwd: row?.cwd || row?.workspace_path || notes[id]?.folder };
    });
    return qgProjects(rows, projectWorkspaces, projectAnnotations);
  }
  function entry(id, project) {
    const row = sessions.get(id) || {};
    const turn = turns.get(id);
    const meta = notes[id] || {};
    return {
      id, titre: row.title || meta.title || row.preview || "Conversation",
      projet: project || projectsFor([id]).find(item => item.sessions.length)?.key || "unassigned",
      moteur: "hermes", voie: "hermes",
      modele: meta.model || row.model || "", effort: meta.effort || "",
      source: "he", maj: timestamp(row.last_active || row.started_at) || turn?.request.debut || 0,
      apercu: row.preview || "", epingle: Boolean(row.pinned ?? meta.pinned),
      archive: Boolean(row.archived ?? meta.archived), direct_disponible: false,
      etat: turn && !turn.response.fin ? "travaille" : row.unread ? "fini" : "",
      depuis: turn?.request.debut,
    };
  }
  async function list(query) {
    const [result, modelData] = await Promise.all([
      fetchJSON(query ? "/api/sessions/search?" + new URLSearchParams({ q: query, limit: 50 })
        : "/api/sessions?limit=100&order=recent"),
      models(), projectMetadata(),
    ]);
    const rows = result.sessions || result.results || [];
    for (const row of rows) {
      if (!row.id) continue;
      sessions.set(row.id, { ...sessions.get(row.id), ...row });
      if (!query) completeMetadata.add(row.id);
    }
    const projects = projectsFor(new Set([...sessions.keys(), ...turns.keys()]));
    const membership = new Map(projects.flatMap(project => project.sessions.map(row => [row.id, project.key])));
    const live = query ? [] : [...turns.keys()].filter(id => !rows.some(row => row.id === id));
    const fils = [...live, ...rows.map(row => row.id).filter(Boolean)].map(id => entry(id, membership.get(id)));
    return { fils: fils.filter(row => query || !row.archive),
      projets: projects.map(project => ({ id: project.key, nom: project.name, url: project.url })), modeles: modelData.models };
  }
  function message(row, index) {
    if (!["user", "assistant"].includes(row.role) || row.display_kind === "hidden") return null;
    const texte = chatText(row.content ?? row.text);
    const attachments = row.attachments || [];
    if (!texte && !attachments.length) return null;
    const item = turnMessage(row.row_id ?? row.id ?? index, row.role === "user" ? "moi" : "agent",
      texte, timestamp(row.timestamp || row.created_at) || index);
    item.images = attachments.filter(file => file.mime.startsWith("image/")).map(file => file.id);
    item.imageNames = Object.fromEntries(attachments.filter(file => file.mime.startsWith("image/"))
      .map(file => [file.id, file.name]));
    item.attachments = attachments.filter(file => !file.mime.startsWith("image/"));
    if (attachments.length && item.role === "moi") {
      item.texte = item.texte.replace(/(?:^|\n)@file:[^\n]+(?=\n|$)/g, "").trimEnd();
      if (item.images.length) {
        item.texte = item.texte.replace(
          /(?:^|\n\n)(?:\[Image attached at: [^\]\n]+\](?:\n|$))+(?:\[screenshot(?: detail=(?:low|high|auto))?\](?:\n|$))*$/,
          "",
        ).trimEnd();
      }
    }
    if (item.role === "agent") replyMetadata(item);
    return item;
  }
  function transcript(rows, attachments) {
    const items = [];
    const tools = new Map();
    for (const [index, row] of rows.entries()) {
      if (row.display_kind === "hidden") continue;
      if (row.role === "tool") {
        const tool = tools.get(row.tool_call_id);
        if (tool) Object.assign(tool, { sortie: chatText(row.content ?? row.text).slice(0, 24_000), etat: "ok" });
        continue;
      }
      const item = message({ ...row, attachments: attachments[row.row_id ?? row.id] }, index);
      if (item?.role === "moi") tools.clear();
      if (item?.role === "agent" && tools.size) {
        item.blocs = [...tools.values(), { t: "texte", x: item.texte, v: 0 }].map((block, rank) => [rank, block]);
        tools.clear();
      }
      if (item) items.push(item);
      for (const call of row.tool_calls || []) {
        const name = call.function?.name || call.name;
        if (!call.id || !name) continue;
        tools.set(call.id, { t: "outil", nom: name, g: name === "terminal" ? "commande" : "autre",
          quoi: String(call.function?.arguments || "").slice(0, 350), v: 0, etat: "ok" });
      }
    }
    return items;
  }
  function restore(id) {
    if (restoring.has(id)) return restoring.get(id);
    const promise = gateway().request("session.resume", { ...route, session_id: id, lazy: true,
      omit_messages: true, inline_images: false }).then(snapshot => {
      reconnect.delete(id);
      snapshots.set(id, Date.now());
      const previous = turns.get(id);
      if (previous?.responding) return previous;
      if (previous && !previous.response.fin && !busy(snapshot)) {
        if (!previous.submitting) {
          stopTurn(previous, snapshot.inflight?.error || "");
          if (snapshot.inflight?.status === "interrupted") previous.response.etat = "arrete";
          renderTools(previous);
        }
        return previous;
      }
      if (!busy(snapshot) && !snapshot.inflight?.error) return previous;
      if (previous?.response.fin && snapshot.inflight?.error &&
          snapshot.turn_started_at && snapshot.turn_started_at <= previous.request.debut) return previous;
      const started = snapshot.turn_started_at || snapshot.started_at || Date.now() / 1000;
      const marker = "hermes-" + started;
      const turn = previous && !previous.response.fin ? previous : {
        id, request: turnMessage(marker, "moi", snapshot.inflight?.user || "", started),
        response: turnMessage(marker + "-reply", "agent", "", started, "en_cours"),
      };
      turn.runtime = snapshot.session_id;
      turn.snapshotAt = Date.now();
      const pending = snapshot.pending_approval;
      const request = snapshot.open_requests?.find(entry => entry.method === "clarify");
      const formerQuestion = turn.response.question;
      if (pending) approval(turn, pending);
      else if (request) clarification(turn, request.id, request.params);
      else {
        turn.interaction = null;
        delete turn.response.question;
      }
      const assistant = snapshot.inflight?.assistant;
      const changed = !previous || previous !== turn ||
        (typeof assistant === "string" && assistant !== turn.response.texte) ||
        JSON.stringify(formerQuestion) !== JSON.stringify(turn.response.question);
      if (typeof assistant === "string") turn.response.texte = assistant;
      if (changed) turn.revision = ++localRevision;
      if (!busy(snapshot)) stopTurn(turn, snapshot.inflight.error);
      renderTools(turn);
      turns.set(id, turn);
      return turn;
    }).finally(() => restoring.delete(id));
    restoring.set(id, promise);
    return promise;
  }
  async function open(id, before, signal) {
    const priorTurn = turns.get(id);
    let data;
    const page = pages.get(id);
    const skip = before ? (page?.offset || 80) : 0;
    const metadata = completeMetadata.has(id) || priorTurn ? null : Promise.all([
      fetchJSON(threadPath(id), { signal }).then(row => {
        sessions.set(id, { ...sessions.get(id), ...row });
        completeMetadata.add(id);
      }).catch(() => {}),
      projectMetadata(),
    ]);
    try {
      data = await fetchJSON(threadPath(id) + "/messages?" + new URLSearchParams({
        limit: 80, order: "latest", inline_images: "false",
        ...(before && page?.cursor ? { before_cursor: page.cursor } : { offset: skip }),
      }), { signal });
    } catch (error) {
      if (!priorTurn || before || error.status !== 404) {
        if (error.status === 404) error.message = "Conversation not found in this profile.";
        throw error;
      }
      data = { messages: [] };
    }
    const rows = data.messages || [];
    const ids = rows.filter(row => row.role === "user").map(row => row.row_id ?? row.id).filter(Number.isSafeInteger);
    if (!before && priorTurn?.rowId && ids.includes(priorTurn.rowId)) await persistAttachments(priorTurn);
    const [lookup, turn] = await Promise.all([
      ids.length ? pluginPost("chat-media-messages", { session: id, row_ids: ids }, signal).catch(() => ({})) : {},
      !before && (reconnect.has(id) || ((!priorTurn || priorTurn.response.fin) && Date.now() - (snapshots.get(id) || 0) > 10_000))
        ? restore(id).catch(() => priorTurn) : priorTurn,
      metadata,
    ]);
    signal?.throwIfAborted();
    const stored = transcript(rows, lookup.messages || {});
    if (before || !page) pages.set(id, { offset: skip + rows.length, cursor: data.pagination?.next_cursor });
    if (pages.size > 100) pages.delete(pages.keys().next().value);
    if (!before) openedAt.set(id, Date.now());
    const currentUser = stored.findLast(row => row.role === "moi");
    const movedOn = turn?.response.fin && currentUser && currentUser.id !== turn.rowId &&
      currentUser.debut > turn.request.debut + 5;
    if (!before && turn && !movedOn) {
      const userIndex = stored.findLastIndex(row => row.role === "moi" &&
        (row.id === turn.rowId || (!turn.rowId && row.texte === turn.request.texte &&
          Math.abs(row.debut - turn.request.debut) < 5)));
      if (userIndex < 0) {
        if (turn.request.texte || turn.request.images.length || turn.request.attachments.length) stored.push(turn.request);
        stored.push(turn.response);
      } else {
        stored[userIndex] = { ...stored[userIndex],
          ...(turn.request.client ? { client: turn.request.client, texte: turn.request.texte,
            images: turn.request.images, imageNames: turn.request.imageNames, attachments: turn.request.attachments } : {}) };
        const finalIndex = stored.findIndex((row, index) => index > userIndex && row.role === "agent" &&
          (turn.finalRowId ? turn.finalRowId === row.id : index === stored.length - 1));
        if (!turn.response.fin || finalIndex < 0) {
          stored.splice(userIndex + 1, stored.length, turn.response);
        } else if (turn.response.blocs.length || turn.response.etat !== "fini") {
          stored[finalIndex] = { ...stored[finalIndex], ...turn.response, id: stored[finalIndex].id };
        }
      }
    }
    const fil = entry(id);
    if (!fil.modele) fil.modele = "Hermès";
    return { fil, messages: stored, rev: String(turn?.revision || 0), encore: data.pagination?.has_more ?? rows.length >= 80 };
  }
  async function readAttachment(id, signal) {
    const chunks = [];
    let offset = 0;
    let block;
    try {
      do {
        block = await pluginPost("chat-media", { id, octet: offset }, signal);
        chunks.push(block.data);
        offset += atob(block.data).length;
      } while (offset < block.taille);
    } catch (error) {
      if (error.status === 404) error.status = 410;
      throw error;
    }
    const bytes = new Uint8Array(offset);
    let index = 0;
    for (const chunk of chunks) for (const char of atob(chunk)) bytes[index++] = char.charCodeAt(0);
    const encoded = [];
    for (let position = 0; position < bytes.length; position += 24_576) {
      encoded.push(btoa(String.fromCharCode(...bytes.subarray(position, position + 24_576))));
    }
    return { mime: block.mime, data: encoded.join("") };
  }
  async function answer(id, body) {
    const turn = turns.get(id);
    const action = turn?.interaction;
    const question = turn?.response.question;
    if (!action || !question || body.question !== question.id || turn.responding) {
      throw Object.assign(new Error("This request has already been answered."), { status: 409 });
    }
    turn.responding = true;
    try {
      const link = gateway();
      const selection = body.value;
      if (action.kind === "approval") {
        const choice = Number.isInteger(selection) ? action.choices[selection] : undefined;
        if (!Object.hasOwn(approvalLabels, choice)) throw Object.assign(new Error("Invalid choice."), { status: 400 });
        const value = await link.request("approval.respond", { ...route, session_id: turn.runtime,
          request_id: action.id, choice });
        if (!value.resolved) throw Object.assign(new Error("This approval request has expired."), { status: 409 });
      } else {
        const choices = typeof selection === "number" ? [action.choices[selection]]
          : Array.isArray(selection) ? selection.map(index => action.choices[index])
            : typeof selection === "string" && selection.trim() ? [selection.trim().slice(0, 4000)] : [];
        if (choices.some(choice => !choice)) throw Object.assign(new Error("Invalid choice."), { status: 400 });
        const value = await link.request("clarify.lock", { ...route, session_id: turn.runtime,
          request_id: action.id, question_id: action.question.qid,
          answer: action.question.multi_select ? choices : choices[0] || null });
        if (value.status === "expired") throw Object.assign(new Error("This question has expired."), { status: 409 });
        turn.answered ||= new Set();
        turn.answered.add(action.question.qid);
      }
      if (turn.interaction === action) {
        delete turn.response.question;
        turn.interaction = null;
        if (action.kind === "clarify") clarification(turn, action.id, action.params);
      }
      turn.revision = ++localRevision;
      return { ok: true };
    } finally { turn.responding = false; }
  }
  async function send(body) {
    const client = String(body.client || "");
    if (!/^c[a-z0-9]{5,60}$/i.test(client)) throw Object.assign(new Error("Invalid message request."), { status: 400 });
    const existing = receipts.get(client);
    if (existing) {
      if (existing.pending) throw Object.assign(new Error("Check the previous message in Hermes before sending it again."), { status: 409 });
      return { fil: existing.id };
    }
    if (sending.has(client)) return sending.get(client);
    const enqueue = async () => {
      const link = gateway();
      let folder;
      if (!body.fil && body.projet) {
        const project = String(body.projet);
        await projectMetadata();
        folder = projectsFor(sessions.keys()).find(item => item.key === project)?.directory
          || (project.startsWith("root:") ? project.slice("root:".length) : undefined);
      }
      const attachments = (body.photos || []).map(value =>
        typeof value === "string" ? { id: value, name: "photo" } : value);
      if (attachments.length > 16 || attachments.some(file => !file || typeof file.id !== "string")) {
        throw Object.assign(new Error("Invalid attachments."), { status: 400 });
      }
      for (const file of attachments) {
        const { mime, data } = await readAttachment(file.id);
        file.mime = mime;
        file.data = data;
        file.name = String(file.name || "attachment").slice(0, 255);
      }
      const runtime = await link.request(body.fil ? "session.resume" : "session.create", body.fil
        ? { ...route, session_id: String(body.fil), omit_messages: true, lazy: true }
        : { ...route, source: "tui", idempotency_key: "hermes-qg:" + (profile || "") + ":" + client,
          ...(folder ? { cwd: folder, cwd_explicit: true } : {}) });
      const id = runtime.stored_session_id || runtime.session_key || runtime.resumed || runtime.session_id;
      if (!id || !runtime.session_id) throw Object.assign(new Error("Hermes did not open this conversation."), { status: 409 });
      if (busy(runtime)) {
        throw Object.assign(new Error("Hermes is already working in this conversation."), { status: 409 });
      }
      const available = await models();
      const selected = available.choices.get(body.modele);
      if (!selected && body.modele && body.modele !== "Hermès" && body.modele !== available.main &&
          body.modele !== sessions.get(body.fil)?.model && body.modele !== runtime.info?.model) {
        throw Object.assign(new Error("This model is no longer available in this profile."), { status: 409 });
      }
      if (selected) {
        const effort = ["low", "medium", "high", "xhigh", "max"].includes(body.effort) ? " --reasoning " + body.effort : "";
        const result = await link.request("config.set", {
          ...route, session_id: runtime.session_id, key: "model",
          value: selected.model + " --provider " + selected.provider + " --session" + effort,
        });
        if (result.confirm_required) throw Object.assign(new Error(result.confirm_message ||
          "Confirm this model in Hermes before using it."), { status: 409 });
      }
      const debut = Date.now() / 1000;
      const texte = String(body.texte || "");
      const turn = { id, runtime: runtime.session_id, revision: ++localRevision, submitting: true,
        media: attachments.map(({ id, name, mime }) => ({ id, name, mime })),
        request: { ...turnMessage(client, "moi", texte, debut), client,
          images: attachments.filter(file => file.mime.startsWith("image/")).map(file => file.id),
          imageNames: Object.fromEntries(attachments.filter(file => file.mime.startsWith("image/"))
            .map(file => [file.id, file.name])),
          attachments: attachments.filter(file => !file.mime.startsWith("image/"))
            .map(({ id, name, mime }) => ({ id, name, mime })) },
        response: turnMessage(client + "-reply", "agent", "", debut, "en_cours"),
      };
      const references = [];
      const queuedImages = [];
      const sessionParams = { ...route, session_id: runtime.session_id };
      const detachImages = () => Promise.allSettled(queuedImages.map(path =>
        link.request("image.detach", { ...sessionParams, path })));
      try {
        for (const file of attachments) {
          if (file.mime.startsWith("image/")) {
            const result = await link.request("image.attach_bytes", { ...sessionParams,
              content_base64: file.data, filename: file.name });
            if (!result?.attached) throw new Error("Hermes did not receive the image.");
            if (result.path) queuedImages.push(result.path);
          } else {
            const result = await link.request("file.attach", { ...sessionParams,
              data_url: "data:" + file.mime + ";base64," + file.data, name: file.name });
            if (!result?.ref_text) throw new Error("Hermes did not receive the file.");
            references.push(result.ref_text);
          }
        }
      } catch (error) {
        await detachImages();
        throw error;
      }
      turns.set(id, turn);
      reconnect.delete(id);
      notes[id] = { ...notes[id], folder: folder || notes[id]?.folder, title: texte.slice(0, 64) || "Photo",
        ...(selected ? { model: selected.id, effort: body.effort } : {}) };
      storage.write("threads", notes);
      const remember = pending => {
        receipts.set(client, { id, pending });
        if (receipts.size > 200) receipts.delete(receipts.keys().next().value);
        storage.write("receipts", [...receipts]);
      };
      remember(true);
      try {
        const receipt = await link.request("prompt.submit", { ...sessionParams,
          text: [texte, ...references].filter(Boolean).join("\n"), queued: true });
        if (!receipt || receipt.voice_stopped || receipt.status === "cancelled") throw new Error("The turn was canceled in Hermes.");
        turn.submitting = false;
        remember(false);
        await persistAttachments(turn, receipt.user_row_id);
        return { fil: id };
      } catch (error) {
        turn.submitting = false;
        if (error.rpcError) {
          await detachImages();
          stopTurn(turn, error.message);
          receipts.delete(client);
          storage.write("receipts", [...receipts]);
        } else {
          reconnect.add(id);
        }
        throw Object.assign(error, { status: 409 });
      }
    };
    const scope = "hermes-qg:send:" + encodeURIComponent(profile || "default") + ":" + (body.fil || client);
    const lock = globalThis.navigator?.locks;
    const promise = (lock ? lock.request(scope, enqueue) : enqueue()).finally(() => sending.delete(client));
    sending.set(client, promise);
    return promise;
  }
  return {
    receipt(client) {
      const value = receipts.get(client);
      return value && !value.pending ? { fil: value.id } : undefined;
    },
    close: () => rpc?.close(),
    async request({ path, action, body, signal }) {
      if (!["/api/parler", "/api/media"].includes(path)) return;
      const id = String(body.fil ?? "");
      switch (action) {
        case "chat_liste": return list(typeof body.cherche === "string" ? body.cherche.trim() : "");
        case "chat_ouvrir": return open(id, body.avant, signal);
        case "chat_attendre": {
          let turn = turns.get(id);
          await new Promise(resolve => setTimeout(resolve, turn && !turn.response.fin ? 450 : 3500));
          signal?.throwIfAborted();
          if (reconnect.has(id) || (turn && !turn.response.fin && !turn.submitting &&
              Date.now() - (turn.snapshotAt || turn.request.debut * 1000) > 4000)) {
            turn = await restore(id).catch(() => turn);
          }
          return { recharger: !turn || String(turn.revision) !== body.rev ||
            (turn.response.fin && Date.now() - (openedAt.get(id) || 0) > 10_000) };
        }
        case "chat_envoyer": return send(body);
        case "chat_answer": return answer(id, body);
        case "chat_ack": {
          const turn = turns.get(id);
          const action = turn?.interaction;
          if (action?.kind === "approval" && body.question === action.id && turn.acknowledged !== action.id) {
            await gateway().request("approval.received", { ...route, session_id: turn.runtime, request_id: action.id });
            turn.acknowledged = action.id;
          }
          return { ok: true };
        }
        case "chat_stop": {
          const turn = turns.get(id);
          if (!turn || turn.response.fin) return { ok: true };
          await gateway().request("session.interrupt", { ...route, session_id: turn.runtime });
          stopTurn(turn);
          turn.response.etat = "arrete";
          return { ok: true };
        }
        case "chat_regler": {
          const fields = {};
          for (const [from, to] of [["titre", "title"], ["archive", "archived"], ["epingle", "pinned"], ["non_lu", "unread"], ["lu", "unread"]]) {
            if (body[from] !== undefined) fields[to] = from === "lu" ? !body[from] : body[from];
          }
          if (Object.keys(fields).length) {
            const path = threadPath(id);
            const snapshot = await fetchJSON(path + "/mutation-snapshot");
            if (!snapshot.exists) throw Object.assign(new Error("Conversation not found."), { status: 404 });
            await update(path, {
              ...fields, ...(profile && !SDK.qgDesktop ? { profile } : {}),
              request_id: crypto.randomUUID(), expected_revision: snapshot.runtime_revision,
              expected_generation: snapshot.runtime_generation,
            });
            sessions.set(id, { ...sessions.get(id), ...fields });
          }
          notes[id] = { ...notes[id], ...(body.modele ? { model: body.modele } : {}), ...(body.effort ? { effort: body.effort } : {}) };
          storage.write("threads", notes);
          return { ok: true, fil: entry(id) };
        }
        case "chat_deposer_photo": {
          const image = body.image || {};
          const data = atob(image.data || "");
          if (!data.length || data.length > 1024 * 1024) {
            throw Object.assign(new Error("Attach the original file again."), { status: 410 });
          }
          const hash = await crypto.subtle.digest("SHA-256", Uint8Array.from(data, char => char.charCodeAt(0)));
          const empreinte = [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, "0")).join("");
          return pluginPost("chat-drafts", { photo: { empreinte, mime: image.mime, taille: data.length,
            octet: 0, data: image.data } }, signal);
        }
        case "chat_deposer_bloc_photo": {
          const { empreinte, mime, taille, octet, data } = body;
          return pluginPost("chat-drafts", { photo: { empreinte, mime, taille, octet, data } }, signal);
        }
        case "chat_brouillons":
          return pluginPost("chat-drafts", { depuis: body.depuis, modif: body.modif, photo: body.photo }, signal);
        case "chat_lire_bloc_photo":
          return pluginPost("chat-media", { id: body.photo, octet: body.octet }, signal);
        case "media": {
          const file = await readAttachment(body.nom || body.image, signal);
          return { ...file, image: file.data };
        }
      }
    },
  };
}
