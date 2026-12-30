(() => {
  const { el } = window.COMMUN;
  let life;
  const doctorStates = {
    blocked: "Waiting for a connected model.",
    pending: "Starting checks…",
    running: "Checking the profile…",
    complete: "Checks complete.",
  };
  const checkStates = {
    ok: "Available", repaired: "Repaired", warning: "Needs attention", error: "Unavailable", pending: "Pending",
  };

  async function checksOnDevice() {
    const hasMic = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
    const hasVoice = Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance);
    const hasFiles = Boolean(window.isSecureContext && window.FileReader && window.crypto?.subtle);
    let micPermission;
    try { micPermission = (await navigator.permissions?.query({ name: "microphone" }))?.state; }
    catch { /* Some browsers expose the permission only after recording. */ }
    const micDetail = !hasMic ? "Open H3 Deck over HTTPS or on localhost in a compatible browser."
      : micPermission === "denied" ? "Allow microphone access in this site's settings."
      : micPermission === "granted" ? "The browser has microphone access."
      : "The browser will ask for permission when you first use dictation.";
    const localVoice = hasVoice && window.speechSynthesis.getVoices().some(voice => voice.localService);
    return [
      { label: "Microphone", state: !hasMic || micPermission === "denied" ? "error"
        : micPermission === "granted" ? "ok" : "warning", detail: micDetail },
      { label: "Photos and files", state: hasFiles ? "ok" : "error", detail: hasFiles
        ? "The browser can prepare attachments."
        : "This page can't prepare attachments." },
      { label: "Read aloud", state: localVoice ? "ok" : hasVoice ? "warning" : "error",
        detail: localVoice ? "At least one local voice is available."
          : hasVoice ? "No local voice found. Check this device's voice settings."
          : "This browser doesn't support reading aloud." },
    ];
  }

  window.VUES.sante = {
    titre: "Health",
    monter(zone) {
      life?.abort();
      life = new AbortController();
      const { signal } = life;
      const panel = el("section", "rb-pan");
      const button = el("button", "ui-btn calme", "Refresh");
      const status = el("p", "rb-note");
      status.setAttribute("role", "status");
      const platforms = el("ul", "rb-note");
      panel.append(el("h2", "ui-maitre", "Hermes status"), status, platforms, button);
      const doctor = el("section", "rb-pan");
      const doctorStatus = el("p", "rb-note");
      doctorStatus.setAttribute("role", "status");
      const checks = el("ul", "rb-note");
      const diagnosis = el("p", "rb-note");
      doctor.append(el("h2", "ui-maitre", "H3 Deck Doctor"), doctorStatus, checks, diagnosis);
      zone.append(panel, doctor);
      let timer;
      let doctorRevision = 0;
      signal.addEventListener("abort", () => clearTimeout(timer), { once: true });

      async function refreshDoctor(refresh = false) {
        const revision = ++doctorRevision;
        clearTimeout(timer);
        try {
          const response = await fetch("/api/qg-doctor", refresh
            ? { signal, method: "POST", body: JSON.stringify({ action: "refresh" }) } : { signal });
          const report = await response.json();
          if (!response.ok) throw new Error(report.erreur || "H3 Deck Doctor is unavailable.");
          const device = await checksOnDevice();
          if (signal.aborted || revision !== doctorRevision) return;
          doctorStatus.textContent = doctorStates[report.state] || "Unknown status.";
          const rows = [...(report.checks || []), ...device];
          checks.replaceChildren(...rows.map(({ label, state, detail }) => {
            const item = el("li", "");
            item.append(el("strong", "", label), " · " + (checkStates[state] || state));
            if (detail) item.append(el("p", "", detail));
            return item;
          }));
          diagnosis.textContent = report.diagnosis || "";
          if (report.state !== "complete") {
            timer = setTimeout(refreshDoctor, report.state === "blocked" ? 15_000 : 2000);
          }
        } catch (error) {
          if (!signal.aborted && revision === doctorRevision) doctorStatus.textContent = error.message;
        }
      }
      async function refresh() {
        button.disabled = true;
        status.textContent = "Checking…";
        try {
          const response = await fetch("/api/qg-health", { signal });
          const data = await response.json();
          if (!response.ok) throw new Error(data.erreur || "Health check unavailable.");
          const gateway = data.gateway_running === true ? "Gateway running"
            : data.gateway_running === false ? "Gateway stopped" : "Gateway status unknown";
          status.textContent = data.version && data.version !== "unknown" ? gateway + " · Hermes " + data.version : gateway;
          const states = { connected: "Connected", running: "Running", disabled: "Disabled",
            stopped: "Stopped", disconnected: "Disconnected", error: "Error", connecting: "Connecting" };
          platforms.replaceChildren(...Object.entries(data.platforms || {}).map(([name, state]) =>
            el("li", "", name + " · " + (states[state] || state))));
        } catch (error) {
          if (!signal.aborted) status.textContent = error.message;
        } finally { button.disabled = false; }
      }
      button.addEventListener("click", () => { refresh(); refreshDoctor(true); }, { signal });
      refresh();
      refreshDoctor();
    },
    demonter() { life?.abort(); },
  };
})();
