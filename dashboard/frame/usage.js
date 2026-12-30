(function () {
  "use strict";

  const { el } = window.COMMUN;
  const periods = [7, 30, 90];
  const amount = new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6,
  });
  const dayLabel = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
  const count = value => Number.isFinite(value) ? value : 0;
  function dollars(value) {
    if (!Number.isFinite(value) || value < 0) return "Unavailable";
    return value > 0 && value < 0.000001 ? "< " + amount.format(0.000001) : amount.format(value);
  }
  const tokens = row => count(row.input_tokens) + count(row.output_tokens);
  const openModels = new Set();

  async function api(path, body) {
    const response = await fetch(path, {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.json();
  }

  function usagePanel(main, snapshot, o) {
    const { h, nombre } = o;
    const makeButton = (title, attrs = {}) => h("button", { type: "button", class: "ui-btn calme", text: title, ...attrs });
    const detail = h("div", { class: "us-rail us-lateral" });
    const view = h("div", { class: "us-page" });
    const status = h("p", { class: "rb-note", role: "status" });
    const body = h("div", { class: "us-quota-apercu" });
    let selected = 30, report, sequence = 0;
    const periodButtons = periods.map(days => makeButton(days + " days", { on: { click: () => load(days) } }));
    const controls = h("div", { class: "ui-segments us-comptes", role: "group", "aria-label": "Date range" }, periodButtons);
    const summary = h("section", { class: "rb-pan us-carte us-quotas", "aria-label": "Hermes usage" },
      h("div", { class: "us-quota-tete" }, h("h2", { class: "ui-maitre", text: "Hermes usage" }), controls), status, body);
    const quotaBody = h("dl", { class: "us-infos", "aria-live": "polite" });
    const quotaButton = makeButton("Show quotas", { on: { click: async () => {
      quotaButton.disabled = true;
      try {
        const { providers } = await api("/api/cockpit/usage", { action: "quotas" });
        const rows = providers.flatMap(provider => {
          const windows = provider.windows.filter(window => Number.isFinite(window.used_percent)
            && (!window.resets_at || Date.parse(window.resets_at) > Date.now()));
          const gauges = provider.gauges.filter(gauge => Number.isFinite(gauge.used_bp));
          return [
            ...windows.map(window => [window.label, window.used_percent]),
            ...gauges.map(gauge => [gauge.label || gauge.title, gauge.used_bp / 100]),
          ].map(([label, used]) => info([provider.name, label].filter(Boolean).join(" · "),
            Math.round(Math.max(0, 100 - used)) + "% remaining"));
        });
        quotaBody.replaceChildren(...rows);
        if (!rows.length) quotaBody.replaceChildren(h("div", { text: providers.some(provider => provider.pending)
          ? "Hermes is checking quotas. Try again in a moment." : "The configured providers reported no quotas." }));
      } catch (_) {
        quotaBody.replaceChildren(h("div", { text: "Quotas are unavailable." }));
      } finally { quotaButton.disabled = false; }
    } } });
    const quotas = h("section", { class: "rb-pan us-carte us-plus", "aria-label": "Quotas" },
      h("h2", { text: "Quotas" }), quotaButton, quotaBody);
    view.append(h("div", { class: "us-rail us-principal" }, summary, quotas), detail);
    main.append(view);

    function info(label, value) {
      return h("div", {}, h("dt", { text: label }), h("dd", { text: value }));
    }

    function totals(data) {
      const { totals: t } = data;
      const costs = data.session_costs || {
        total_actual_cost: t.total_actual_cost || null,
        total_estimated_cost: t.total_estimated_cost || null,
      };
      const metric = (label, value) => h("div", { class: "us-quota-mesure" }, h("small", { text: label }),
        h("strong", { class: "us-reste", text: value }));
      return h("div", { class: "us-quota-mesures" },
        metric("Tokens", nombre(count(t.total_input) + count(t.total_output))),
        metric("Actual cost", dollars(costs.total_actual_cost)), metric("Estimated cost", dollars(costs.total_estimated_cost)));
    }

    function timeline(data) {
      const rows = data.daily.filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row.day)).slice().reverse();
      const results = h("dl", { class: "us-infos", "aria-live": "polite" });
      const picker = h("select", { "aria-label": "Select a day" }, rows.map(row =>
        h("option", { value: row.day, text: dayLabel.format(new Date(row.day + "T00:00:00Z")) })));
      const select = () => {
        const row = rows.find(day => day.day === picker.value);
        results.replaceChildren(info("Input tokens", nombre(count(row.input_tokens))),
          info("Output tokens", nombre(count(row.output_tokens))), info("API calls", nombre(count(row.api_calls))),
          info("Actual cost", dollars(row.actual_cost || null)), info("Estimated cost", dollars(row.estimated_cost || null)));
      };
      const section = h("section", { class: "rb-pan us-carte us-plus", "aria-label": "Daily usage" }, h("h2", { text: "Daily usage" }));
      if (!rows.length) {
        section.append(h("p", { class: "rb-note", text: "No usage recorded for this period." }));
        return section;
      }
      picker.onchange = select;
      select();
      section.append(picker, results);
      return section;
    }

    function perModel(data) {
      const names = data.by_model.filter(row => typeof row.model === "string" && row.model).slice()
        .sort((a, b) => tokens(b) - tokens(a));
      return h("section", { class: "rb-pan us-carte us-plus", "aria-label": "Spending by model" },
        h("h2", { text: "Spending by model" }), names.length ? names.map(row => h("details", {
          class: "us-ligne", open: openModels.has(row.model), on: { toggle: event => {
            if (event.currentTarget.open) openModels.add(row.model);
            else openModels.delete(row.model);
          } },
        }, h("summary", {}, h("div", { class: "us-tete" }, h("b", { style: "overflow-wrap:anywhere", text: row.model }),
          h("span", { class: "us-valeur", text: dollars(row.estimated_cost || null) }),
          h("small", { text: nombre(tokens(row)) + " tokens" }))),
        h("div", { class: "us-corps" }, h("dl", { class: "us-infos" },
          info("Input tokens", nombre(count(row.input_tokens))), info("Output tokens", nombre(count(row.output_tokens))),
          info("API calls", nombre(count(row.api_calls))), info("Estimated cost", dollars(row.estimated_cost || null)))))) :
          h("p", { class: "rb-note", text: "No model usage recorded for this period." }));
    }

    function breakdown(title, rows, label) {
      if (!Array.isArray(rows) || !rows.length) return [];
      return [h("section", { class: "rb-pan us-carte us-plus", "aria-label": title },
        h("h2", { text: title }), rows.map(row => {
          const duration = Number.isFinite(row.elapsed_seconds)
            ? new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(row.elapsed_seconds / 60) + " min"
            : "Unavailable";
          return h("details", { class: "us-ligne" },
            h("summary", { text: label(row), title: row.project || "" }),
            h("dl", { class: "us-infos" }, info("Tokens", nombre(count(row.tokens))),
              info("Completed session time", duration),
              info("Actual cost", dollars(row.actual_cost)), info("Estimated cost", dollars(row.estimated_cost))));
        }))];
    }

    function paint(data) {
      report = data;
      status.hidden = true;
      body.replaceChildren(totals(data));
      detail.replaceChildren(perModel(data), timeline(data),
        ...breakdown("By project", data.by_project, row => row.project?.split(/[\\/]/).filter(Boolean).at(-1) || "No project"),
        ...breakdown("By routine", data.by_routine, row => row.title || row.job_id || "Unnamed routine"));
    }

    async function load(days) {
      selected = days;
      const current = ++sequence;
      periodButtons.forEach((button, index) => button.setAttribute("aria-pressed", String(periods[index] === days)));
      detail.replaceChildren();
      body.replaceChildren();
      status.hidden = false;
      status.textContent = "Loading usage…";
      summary.setAttribute("aria-busy", "true");
      try {
        const data = await api("/api/cockpit/usage", { action: "usage", days });
        if (current === sequence) paint(data);
      } catch (_) {
        if (current === sequence) status.replaceChildren("Usage report unavailable. ", makeButton("Try again", { on: { click: () => load(days) } }));
      } finally {
        if (current === sequence) summary.removeAttribute("aria-busy");
      }
    }

    periodButtons[1].setAttribute("aria-pressed", "true");
    if (snapshot?.usage_hermes) paint(snapshot.usage_hermes);
    else load(selected);
    return {
      refresh(data) {
        if (!data?.usage_hermes || selected !== 30 || main.contains(document.activeElement) || detail.querySelector("details[open]")) return;
        if (JSON.stringify(data.usage_hermes) !== JSON.stringify(report)) paint(data.usage_hermes);
      },
      close() { ++sequence; },
    };
  }

  let usage;
  window.VUES.conso = {
    titre: "Spending",
    preparer() {},
    monter(main, snapshot, o) { usage = usagePanel(main, snapshot, o); },
    maj(data) { usage?.refresh(data); },
    demonter() { usage?.close(); usage = undefined; },
  };

  const speech = window.speechSynthesis;
  if ((speech && window.SpeechSynthesisUtterance) || window.AudioContext) {
    let rate = 1, spoken;
    const readRate = () => api("/api/cockpit/cap", { action: "lire_vitesse" }).then(data => {
      const speed = Number.parseInt(data.valeur, 10);
      if (Number.isFinite(speed)) rate = 1 + speed / 100;
    }).catch(() => {});
    document.addEventListener("vitesse-voix", readRate);
    readRate();
    window.addEventListener("qg-lecture", event => {
      if (event.detail === null) spoken?.stop();
    });
    window.ECOUTER = (zone, _key, content, label = "Listen", language = "fr") => {
      const button = el("button", "ui-btn ui-ecouter");
      button.type = "button";
      button.setAttribute("aria-label", label);
      button.title = label;
      button.append(window.COMMUN.pictogramme("lire20"));
      button.onclick = async () => {
        const previous = spoken;
        previous?.stop();
        if (previous?.button === button) return;
        const text = content().trim();
        if (!text) return;
        const finish = () => {
          button.setAttribute("aria-label", label);
          button.title = label;
          if (spoken === player) spoken = undefined;
        };
        const player = { button, stop: finish };
        spoken = player;
        button.setAttribute("aria-label", "Stop reading");
        button.title = "Stop reading";
        const voices = speech?.getVoices().filter(voice => voice.localService) || [];
        const voice = voices.find(voice => voice.lang.startsWith(language)) || voices[0];
        if (voice && window.SpeechSynthesisUtterance) {
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.rate = rate;
          utterance.voice = voice;
          utterance.lang = voice.lang;
          utterance.onend = utterance.onerror = finish;
          player.stop = () => { utterance.onend = utterance.onerror = null; speech.cancel(); finish(); };
          speech.speak(utterance);
          return;
        }
        const cancel = new AbortController();
        let audio;
        const stop = player.stop = () => {
          cancel.abort();
          audio?.close().catch(() => {});
          finish();
        };
        try {
          audio = new AudioContext();
          await audio.resume();
          const response = await fetch("/api/qg-read-aloud", {
            method: "POST", signal: cancel.signal, body: JSON.stringify({ action: "speak", text }),
          });
          const data = await response.json();
          if (!response.ok || !/^data:audio\/[a-z0-9.+-]+;base64,/i.test(data.data_url || "")) {
            throw new Error(data.erreur || "Read aloud is unavailable.");
          }
          const bytes = await (await fetch(data.data_url, { signal: cancel.signal })).arrayBuffer();
          const track = audio.createBufferSource();
          track.buffer = await audio.decodeAudioData(bytes);
          if (cancel.signal.aborted) return;
          track.playbackRate.value = rate;
          track.connect(audio.destination);
          track.onended = () => { if (!cancel.signal.aborted) stop(); };
          track.start();
        } catch (error) {
          if (cancel.signal.aborted) return;
          stop();
          button.setAttribute("aria-label", error.message);
          button.title = error.message;
        }
      };
      zone.append(button);
      return button;
    };
  }

  const config = window.VUES.configuration;
  const mountConfig = config.monter;
  const findConfig = config.trouver;
  config.monter = (zone, _data, o) => {
    mountConfig(zone, null, o);
    window.QG_NOTIFICATIONS.mount(zone.querySelector(".ui-comptes") || zone);
    zone.querySelector('select[aria-label="Routines"]')?.closest("label").remove();
    const voice = zone.querySelector('[data-bloc="Read aloud"]');
    if (voice && window.ECOUTER) {
      const help = voice.querySelector(".ui-precision");
      if (help) help.textContent = "Uses this device or the Hermes profile’s voice";
      window.ECOUTER(voice, "preview", () => "This is how fast chat replies are read aloud.", "Preview reading speed", "en");
    } else {
      voice?.remove();
    }
    zone.querySelector(".ui-registre-deux > .ui-comptes:empty")?.remove();
  };
  config.trouver = (data, query) => findConfig(data, query).filter(row =>
    ["Models", "Text size", "Appearance", "Your ideas", "Notifications", "Quiet hours", "On this device", ...(window.ECOUTER ? ["Read aloud"] : [])].includes(row.nom));
})();
