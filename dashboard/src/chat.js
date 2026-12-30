const CHAT_PAGE_SIZE = 80;

function chatScopedPath(path, profile, params = {}) {
  const query = new URLSearchParams(params);
  if (profile) query.set("profile", profile);
  return query.size ? `${path}?${query}` : path;
}

function chatNativeHref(profile, id) {
  const prefix = (window.__HERMES_BASE_PATH__ || "").replace(/^\/+|\/+$/g, "");
  return chatScopedPath(`${prefix ? "/" + prefix : ""}/chat`, profile, id ? { resume: id } : {});
}

function chatText(value) {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value.map((part) => {
    if (typeof part === "string") return part;
    if (typeof part?.text === "string") return part.text;
    if (["image", "image_url", "input_image"].includes(part?.type)) return "[Image]";
    return "";
  }).filter(Boolean).join("\n");
}

function chatMessageRows(rows) {
  return rows.flatMap((row) => {
    if (!row || !["user", "assistant"].includes(row.role) || row.display_kind === "hidden") return [];
    const text = chatText(row.content ?? row.text);
    return text.trim() ? [{ role: row.role, text, id: row.row_id ?? row.id }] : [];
  });
}

function chatTranscript(profile, id, signal, cursor, offset = 0) {
  return SDK.fetchJSON(chatScopedPath(`/api/sessions/${encodeURIComponent(id)}/messages`, profile, {
    limit: String(CHAT_PAGE_SIZE), order: "latest", inline_images: "false",
    ...(cursor ? { before_cursor: cursor } : offset ? { offset: String(offset) } : {}),
  }), { signal });
}

function chatRpc(profile, onEvent, onDisconnect) {
  if (typeof SDK.qgSubmitRequest === "function" && typeof SDK.qgListenEvents === "function") {
    const request = SDK.qgCaptureRequest?.() || SDK.qgSubmitRequest;
    const unsubscribe = SDK.qgListenEvents(onEvent, onDisconnect);
    return {
      request,
      close() { unsubscribe?.(); },
    };
  }
  let socket;
  let sequence = 0;
  let closed = false;
  const pending = new Map();
  const unavailable = () => new Error("Connection to Hermes lost.");
  const abort = () => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(unavailable());
    }
    pending.clear();
  };
  const connected = Promise.resolve().then(async () => {
    const url = await SDK.buildWsUrl("/api/ws", profile ? { profile } : undefined);
    if (closed) throw unavailable();
    await new Promise((resolve, reject) => {
      socket = new WebSocket(url);
      const fail = () => {
        clearTimeout(timeout);
        reject(unavailable());
        abort();
        if (!closed) onDisconnect();
      };
      const timeout = setTimeout(() => {
        fail();
        socket.close();
      }, 15000);
      socket.onopen = () => {
        clearTimeout(timeout);
        resolve();
      };
      socket.onerror = fail;
      socket.onclose = fail;
      socket.onmessage = ({ data }) => {
        if (closed || typeof data !== "string") return;
        for (const line of data.split("\n")) {
          let frame;
          try { frame = JSON.parse(line); } catch { continue; }
          if (!frame || typeof frame !== "object") continue;
          if (frame.method) {
            onEvent(frame.method === "event" ? frame.params : { ...frame.params, type: frame.method });
            continue;
          }
          const request = pending.get(frame.id);
          if (!request) continue;
          pending.delete(frame.id);
          clearTimeout(request.timer);
          if (frame.error) {
            request.reject(Object.assign(new Error(frame.error.message), { rpcError: true }));
          } else {
            request.resolve(frame.result);
          }
        }
      };
    });
  });
  return {
    async request(method, params) {
      await connected;
      if (closed || socket.readyState !== WebSocket.OPEN) throw unavailable();
      const id = `qg-${++sequence}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error("Hermes did not respond in time."));
        }, 45000);
        pending.set(id, { resolve, reject, timer });
        try {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
        } catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        }
      });
    },
    close() {
      closed = true;
      abort();
      socket?.close();
    },
  };
}

function ChatMessage({ row }) {
  const self = row.role === "user";
  return h("article", { className: `hqg-chat-message${self ? " hqg-chat-message-self" : ""}` },
    h("div", { className: "hqg-chat-speaker" }, self ? "You" : "Hermes"),
    h("div", { className: "hqg-chat-message-text" }, row.text.split(/(```[^\n]*\n[\s\S]*?```)/).map((part, index) => {
      if (part.startsWith("```") && part.endsWith("```")) {
        return h("pre", { key: index }, h("code", null, part.slice(part.indexOf("\n") + 1, -3).trimEnd()));
      }
      return part || null;
    })),
  );
}

function ChatNativeLink({ profile, id, icon = false }) {
  const label = "Open in Hermes Chat";
  const href = chatNativeHref(profile, id);
  return h("a", {
    className: icon ? "hqg-chat-native" : undefined, href, title: label, "aria-label": label,
    onClick: typeof SDK.qgOpenNativeChat !== "function" ? undefined : (event) => {
      event.preventDefault();
      Promise.resolve().then(() => SDK.qgOpenNativeChat({ profile, sessionId: id }))
        .catch(() => window.location.assign(href));
    },
  }, icon ? h(QgIcon, { name: "link" }) : label);
}

function ChatPane({ profile, session, sessionId, workspace, onCreated, reloadSessions, showThreads, draft, writeDraft }) {
  const seedId = useRef(sessionId);
  const [storedId, setStoredId] = useState(sessionId);
  const [fallbackId, setFallbackId] = useState(sessionId);
  const [history, setHistory] = useState({ status: sessionId ? "loading" : "ready", rows: [], page: {} });
  const [olderLoading, setOlderLoading] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [localRows, setLocalRows] = useState([]);
  const [stream, setStream] = useState("");
  const [phase, setPhase] = useState("");
  const [notice, setNotice] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const turnRef = useRef(null);
  const historyAbort = useRef(null);
  const alive = useRef(true);
  const transcript = useRef(null);
  const pin = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      turnRef.current?.rpc?.close();
      clearTimeout(turnRef.current?.timeout);
      turnRef.current = null;
      historyAbort.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!seedId.current) return;
    const controller = new AbortController();
    historyAbort.current = controller;
    chatTranscript(profile, seedId.current, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      setHistory({ status: "ready", rows: chatMessageRows(data.messages || []), page: data.pagination || {} });
    }).catch(() => {
      if (!controller.signal.aborted) setHistory({ status: "error", rows: [], page: {} });
    });
    return () => controller.abort();
  }, [profile, historyVersion]);

  useEffect(() => {
    if (pin.current && transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [history, localRows, stream, phase]);

  async function loadOlder() {
    if (olderLoading) return;
    setOlderLoading(true);
    const controller = new AbortController();
    historyAbort.current = controller;
    try {
      const page = history.page;
      const older = await chatTranscript(profile, seedId.current, controller.signal, page.next_cursor,
        (page.offset || 0) + (page.returned || CHAT_PAGE_SIZE));
      if (!alive.current || controller.signal.aborted) return;
      pin.current = false;
      setHistory((previous) => ({ ...previous, rows: [...chatMessageRows(older.messages || []), ...previous.rows], page: older.pagination || {} }));
    } catch {
      if (alive.current && !controller.signal.aborted) setNotice("Older messages could not be opened. Try again.");
    } finally {
      if (alive.current) setOlderLoading(false);
    }
  }

  function endTurn(turn, error = "") {
    if (turnRef.current !== turn) return;
    turnRef.current = null;
    clearTimeout(turn.timeout);
    turn.rpc?.close();
    setPhase("");
    setStream("");
    if (error) setNotice(error);
    if (turn.acknowledged) {
      const reply = chatText(turn.completed?.text) || turn.stream;
      setLocalRows((rows) => [...rows, { role: "user", text: turn.text }, ...(reply ? [{ role: "assistant", text: reply }] : [])]);
      writeDraft("");
      if (reloadSessions) reloadSessions();
    }
  }

  function completeTurn(turn) {
    if (!turn.acknowledged || !turn.completed) return;
    const outcome = turn.completed;
    const failed = ["error", "failed", "interrupted", "cancelled", "aborted"].includes(outcome.status);
    endTurn(turn, outcome.warning || outcome.error || outcome.failure_reason || (failed
      ? "Hermes ended this turn. Open Hermes Chat for details." : ""));
  }

  function handleTurnEvent(turn, event) {
    if (!event || turnRef.current !== turn || !turn.sid
      || (event.session_id !== turn.sid && event.session_id !== turn.storedId)) return;
    const payload = event.payload || {};
    const type = event.type;
    if (["approval", "clarify", "approval.request", "clarify.request", "connection.request"].includes(type)) {
      setNotice("Hermes needs your input. Open Hermes Chat to continue.");
      return;
    }
    if (!turn.submitted) return;
    if (type === "message.start") {
      if (turn.submissionId && payload.user_submission_id && payload.user_submission_id !== turn.submissionId) return;
      turn.turnId = payload.turn_id;
      setPhase("streaming");
    } else if (type === "message.delta") {
      if (turn.turnId && payload.turn_id && payload.turn_id !== turn.turnId) return;
      if (typeof payload.text !== "string") return;
      turn.stream += payload.text;
      setStream(turn.stream);
    } else if (type === "message.complete") {
      turn.completed = payload;
      completeTurn(turn);
    } else if (type === "error" || type === "session.reclaimed") {
      turn.completed = { error: payload.message || "This conversation became unavailable." };
      completeTurn(turn);
    }
  }

  async function submit(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || turnRef.current || uncertain || history.status === "loading" || !alive.current) return;
    setNotice("");
    setPhase("sending");
    pin.current = true;
    const turn = { text, sid: "", stream: "", submitted: false, acknowledged: false, completed: null };
    turnRef.current = turn;
    const route = profile ? { profile } : {};
    try {
      turn.rpc = chatRpc(profile, (frame) => handleTurnEvent(turn, frame), () => {
        if (turnRef.current !== turn || !turn.submitted) return;
        setUncertain(true);
        endTurn(turn, "Connection interrupted. Check the message in Hermes Chat before resending.");
      });
      const runtime = await turn.rpc.request(storedId ? "session.resume" : "session.create", storedId
        ? { ...route, session_id: storedId, omit_messages: true }
        : { ...route, source: "tui", ...(workspace ? { cwd: workspace, cwd_explicit: true } : {}) });
      if (turnRef.current !== turn) return;
      if (typeof runtime?.session_id !== "string" || !runtime.session_id) {
        throw new Error("Hermes did not open the conversation.");
      }
      if (storedId && (runtime.running || runtime.inflight || runtime.pending_approval || runtime.open_requests?.length
        || ["starting", "streaming", "working", "waiting", "resuming"].includes(runtime.status))) {
        endTurn(turn, "This conversation is busy. Continue in Hermes Chat.");
        return;
      }
      turn.sid = runtime.session_id;
      turn.storedId = runtime.stored_session_id || runtime.session_key || runtime.resumed || runtime.session_id;
      setFallbackId(turn.storedId);
      turn.submitted = true;
      const receipt = await turn.rpc.request("prompt.submit", { session_id: turn.sid, text });
      if (turnRef.current !== turn) return;
      if (!receipt || receipt.voice_stopped || receipt.status === "cancelled") {
        endTurn(turn, "Hermes did not start a reply.");
        return;
      }
      turn.acknowledged = true;
      turn.submissionId = receipt.submission_id;
      if (!storedId) {
        setStoredId(turn.storedId);
        onCreated(turn.storedId);
      }
      if (reloadSessions) reloadSessions();
      setPhase(receipt.status === "queued" ? "queued" : "streaming");
      if (receipt.status === "steered" || receipt.status === "redirected") {
        endTurn(turn, "Message received by Hermes. Open Hermes Chat to follow the reply.");
        return;
      }
      turn.timeout = setTimeout(() => {
        setUncertain(true);
        endTurn(turn, "The reply is taking longer. Continue in Hermes Chat.");
      }, 300000);
      completeTurn(turn);
    } catch (error) {
      if (turnRef.current !== turn) return;
      const unknown = turn.submitted && !error.rpcError;
      if (unknown) setUncertain(true);
      endTurn(turn, unknown
        ? "The message could not be confirmed. Check Hermes Chat before resending."
        : (error.rpcError && error.message) || "Hermes could not open this conversation. Try again or open Hermes Chat.");
    }
  }

  const olderAvailable = history.page.has_more ?? (history.page.returned === CHAT_PAGE_SIZE);
  const hasMessages = history.rows.length > 0 || localRows.length > 0;
  const title = session ? qgTitle(session) : (localRows[0]?.text || (storedId
    ? "Conversation" : "New conversation"));
  const disabled = !!phase || uncertain || history.status === "loading";
  return h("section", { className: "hqg-chat-pane", "aria-label": title },
    h("header", { className: "hqg-chat-header" },
      h(QgButton, { icon: "arrow", label: "Conversations", className: "hqg-chat-back", onClick: showThreads }),
      h("div", { className: "hqg-chat-heading" },
        h("h2", null, title),
        (session?.model || workspace) && h("span", { title: workspace || session.model }, session?.model || workspace)),
      h(ChatNativeLink, { profile, id: fallbackId, icon: true }),
    ),
    h("div", { className: "hqg-chat-history", ref: transcript, tabIndex: 0, "aria-label": "Messages", onScroll: (event) => {
      const element = event.currentTarget;
      pin.current = element.scrollHeight - element.scrollTop - element.clientHeight < 50;
    } }, h("div", { className: "hqg-chat-transcript" },
      history.status === "loading" && h("p", { className: "hqg-chat-state", role: "status" }, "Opening conversation…"),
      history.status === "error" && h("div", { className: "hqg-chat-state" },
        h("p", { role: "alert" }, "Messages could not be loaded."),
        h(QgButton, { text: "Try again", onClick: () => { setHistory((old) => ({ ...old, status: "loading" })); setHistoryVersion((v) => v + 1); } })),
      olderAvailable && h(QgButton, { className: "hqg-chat-older", text: olderLoading
        ? "Loading…" : "Earlier messages", onClick: loadOlder, disabled: olderLoading }),
      !hasMessages && !phase && history.status === "ready" && h("div", { className: "hqg-chat-empty" },
        h(QgIcon, { name: "chat", size: 34 }),
        h("p", null, storedId ? "No messages yet" : "What are we working on?")),
      history.rows.map((row, index) => h(ChatMessage, { key: row.id ?? `history-${index}`, row })),
      localRows.map((row, index) => h(ChatMessage, { key: `sent-${index}`, row })),
      phase && h(ChatMessage, { row: { role: "user", text: turnRef.current?.text || draft } }),
      stream && h(ChatMessage, { row: { role: "assistant", text: stream } }),
    )),
    h("form", { className: "hqg-chat-composer", onSubmit: submit },
      notice && h("p", { className: "hqg-chat-notice", role: "status" }, notice, " ",
        h(ChatNativeLink, { profile, id: fallbackId })),
      phase && h("p", { className: "hqg-chat-status", role: "status" }, phase === "sending"
        ? "Sending…" : phase === "queued"
          ? "Waiting for Hermes…" : "Hermes is replying…"),
      h("div", { className: "hqg-chat-compose-row" },
        h("textarea", {
          rows: 1, value: draft, onChange: (event) => writeDraft(event.target.value), readOnly: !!phase,
          placeholder: "Message Hermes", "aria-label": "Message to Hermes",
          onKeyDown: (event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (!window.matchMedia("(pointer: fine)").matches) return;
            event.preventDefault();
            if (!disabled) event.currentTarget.form.requestSubmit();
          },
        }),
        h(QgButton, { type: "submit", icon: "arrow", label: "Send", className: "hqg-primary hqg-chat-send", disabled: disabled || !draft.trim() }),
      ),
    ),
  );
}

function ChatView({ profile, sessions = [], selectedId, selectSession, reloadSessions, query = "", workspace, newChatRequest = 0 }) {
  const [mobilePane, setMobilePane] = useState(Boolean(selectedId || workspace || newChatRequest));
  const [fresh, setFresh] = useState({ version: 0, created: null });
  const [drafts, setDrafts] = useState({});
  const [search, setSearch] = useState(null);
  const lastNewChat = useRef(newChatRequest);
  const needle = query.trim();
  const searchMatches = search?.profile === profile && search?.needle === needle ? search : null;
  const openId = selectedId || null;
  const isFresh = !openId || openId === fresh.created;
  const threadKey = `${profile || ""}/${isFresh ? `draft:${fresh.version}` : `session:${openId}`}`;

  useEffect(() => { if (selectedId || workspace) setMobilePane(true); }, [selectedId, workspace]);

  useEffect(() => {
    if (lastNewChat.current === newChatRequest) return;
    lastNewChat.current = newChatRequest;
    setFresh((previous) => ({ version: previous.version + 1, created: null }));
    setMobilePane(true);
  }, [newChatRequest]);

  useEffect(() => {
    if (!needle) return;
    setMobilePane(false);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      SDK.fetchJSON(chatScopedPath("/api/sessions/search", profile, { q: needle, limit: "50" }), { signal: controller.signal })
        .then((data) => {
          if (!controller.signal.aborted) setSearch({ profile, needle, rows: data.results || [] });
        }).catch(() => {
          if (!controller.signal.aborted) setSearch({ profile, needle, rows: [], error: true });
        });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [needle, profile]);

  const rows = useMemo(() => {
    if (!needle) return sessions;
    const terms = needle.toLocaleLowerCase().split(/\s+/);
    const local = sessions.filter((session) => terms.every((term) =>
      `${session.title || ""} ${session.preview || ""} ${session.id}`.toLocaleLowerCase().includes(term)));
    const merged = new Map(local.map((session) => [session.id, session]));
    for (const result of searchMatches?.rows || []) {
      const id = result.session_id || result.id;
      if (id) merged.set(id, { ...merged.get(id), ...result, id });
    }
    return Array.from(merged.values());
  }, [sessions, needle, searchMatches]);

  const selected = sessions.find((row) => row.id === openId) || rows.find((row) => row.id === openId);
  const newLabel = "New conversation";
  const writeDraft = (value) => setDrafts((previous) => {
    const next = { ...previous };
    if (value) next[threadKey] = value;
    else delete next[threadKey];
    return next;
  });

  return h("div", { className: `hqg-chat-layout${mobilePane ? " hqg-chat-mobile-pane" : ""}` },
    h("aside", { className: "hqg-chat-sidebar", "aria-label": "Conversations" },
      h("header", { className: "hqg-chat-list-head" },
        h("h2", null, "Conversations"),
        h(QgButton, { icon: "plus", label: newLabel, className: "hqg-chat-new", onClick: () => {
          if (isFresh && !openId) writeDraft("");
          setFresh((previous) => ({ version: previous.version + 1, created: null }));
          selectSession(null);
          setMobilePane(true);
        } })),
      h("div", { className: "hqg-chat-thread-list" },
        needle && !searchMatches && h("p", { className: "hqg-chat-list-status", role: "status" }, "Searching…"),
        searchMatches?.error && h("p", { className: "hqg-chat-list-status", role: "status" },
          "Showing matches from recent conversations."),
        !rows.length && (!needle || searchMatches) && h("p", { className: "hqg-chat-list-status" }, needle
          ? "No matching conversations" : "No conversations yet"),
        rows.map((row) => {
          const stamp = row.last_active || row.started_at || row.session_started;
          const title = qgTitle(row);
          const summary = row.snippet || row.preview || row.model || "";
          return h("button", { type: "button", key: row.id, "aria-current": row.id === openId ? "true" : undefined,
            className: "hqg-chat-thread", onClick: () => { selectSession(row.id); setMobilePane(true); } },
            h("span", { className: "hqg-chat-thread-title", title }, title),
            stamp && h("time", { className: "hqg-chat-thread-date" }, qgDate(stamp)),
            summary && summary !== title && h("span", { className: "hqg-chat-thread-preview" }, summary),
          );
        }),
      ),
    ),
    h(ChatPane, { key: threadKey, profile, session: selected, sessionId: openId, workspace: isFresh && !openId ? workspace : null,
      onCreated: (id) => { setFresh((previous) => ({ ...previous, created: id })); selectSession(id); },
      reloadSessions, showThreads: () => setMobilePane(false), draft: drafts[threadKey] || "", writeDraft }),
  );
}
