/* vues/depenses-detail.js */
/* Détail des dépenses par topic Telegram et par modèle, sur 24 h ou 7 jours (couche 3 de la carte Dépenses).
   Données : /api/depenses du tableau de bord (depenses.py), lu une fois par ouverture, cache serveur 5 min.
   Trois sources jamais additionnées : agent (transcripts Claude Code, exact), Hermès (cumul par session, approximatif),
   CEO (tokens estimés par passage). Coût = tarif catalogue, jamais une facture. Appelé par modeles.js : window.DEPDETAIL.panneau(o). */
(function () {
  "use strict";

  const nf = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
  const usd = (n, inconnu) => !n && inconnu ? "not measured" : COMMUN.dollars(n || 0) + (inconnu ? "+" : "");
  const somme = (x) => x.agent.usd + x.ceo.usd;
  const CLE = "cockpit.usage.depdetail.periode.v1";
  let periode = "24h";
  try { if (localStorage.getItem(CLE) === "7j") periode = "7j"; } catch (e) { /* stockage fermé */ }

  function cases(o, a, titre) {
    return o.h("dl", { class: "dd-cases", title: titre },
      [["appels", nf.format(a.appels)], ["input", o.compact(a.entree)], ["sortie", o.compact(a.sortie)],
        ["cache reads", o.compact(a.cache_lu)], ["cache writes", o.compact(a.cache_ecrit)]].map(([k, v]) =>
        o.h("div", {}, o.h("dt", { text: k }), o.h("dd", { text: v }))));
  }

  function ligneTopic(o, t) {
    const a = t.agent, c = t.ceo, tot = somme(t);
    const part = tot > 0 ? Math.round((100 * c.usd) / tot) : 0;
    return o.h("details", { class: "dd-t" },
      o.h("summary", {},
        o.h("span", { class: "dd-nom" }, o.h("b", { text: t.nom }), o.h("small", { text: "fil " + t.topic })),
        o.h("span", { class: "dd-usd", title: "Agent and CEO, estimated at list price" }, usd(tot, a.usd_inconnu), o.h("small", { text: nf.format(a.appels) + " appels" })),
        o.h("span", { class: "dd-ceo", title: "CEO share of agent and CEO cost (estimated CEO tokens)" }, "CEO " + part + " %")),
      o.h("div", { class: "dd-corps" },
        o.h("h4", { text: "Agent (exact)" }), cases(o, a, "Claude Code transcripts"),
        c.appels ? o.h("h4", { text: "CEO (estimated: " + nf.format(c.appels) + " passages)" }) : null,
        c.appels ? cases(o, c, "Estimated CEO tokens, excluding output and cache") : null,
        t.hermes.appels ? o.h("h4", { text: "Hermes (approximate, excluded from total)" }) : null,
        t.hermes.appels ? cases(o, t.hermes, "state.db : cumul par session") : null,
        o.h("h4", { text: "By model" }),
        t.modeles.map((m) => o.h("div", { class: "dd-m" },
          o.h("span", { text: m.modele }),
          o.h("span", { text: nf.format(m.agent.appels + m.ceo.appels) + " requests · " + o.compact(m.agent.entree + m.agent.sortie + m.agent.cache_lu + m.agent.cache_ecrit + m.ceo.entree) + " tokens" }),
          o.h("b", { text: usd(somme(m), m.agent.usd_inconnu) })))));
  }

  function panneau(o) {
    const racine = o.h("div", { class: "dd" });
    let data = null;
    const rendre = () => {
      racine.textContent = "";
      const bouton = (p, lib) => o.h("button", { type: "button", class: "dd-p ui-btn", "aria-pressed": String(periode === p), on: { click: () => { periode = p; try { localStorage.setItem(CLE, p); } catch (e) { /* ignoré */ } rendre(); } }, text: lib });
      racine.append(o.h("div", { class: "dd-tete" }, o.h("h3", { text: "By topic and model" }), o.h("div", { class: "dd-per" }, bouton("24h", "24 h"), bouton("7j", "7 jours"))));
      if (!data) { racine.append(o.h("p", { class: "rb-note", text: "Loading spending…" })); return; }
      if (data.erreur) { racine.append(o.h("p", { class: "rb-note", text: "Details unavailable: " + data.erreur })); return; }
      const P = data.periodes[periode], T = P.total;
      racine.append(
        o.h("p", { class: "dd-tot" }, "Agent " + usd(T.agent.usd, T.agent.usd_inconnu) + " · CEO " + usd(T.ceo.usd) + " estimated · " + nf.format(T.agent.appels) + " appels agent"),
        o.h("div", { class: "dd-liste" }, P.topics.filter((t) => t.agent.appels || t.ceo.appels).slice(0, 25).map((t) => ligneTopic(o, t))),
        o.h("h4", { class: "dd-h", text: "By model" }),
        o.h("div", { class: "dd-liste" }, P.modeles.filter((m) => m.agent.appels || m.ceo.appels).map((m) => o.h("details", { class: "dd-t" },
          o.h("summary", {}, o.h("span", { class: "dd-nom" }, o.h("b", { text: m.modele })),
            o.h("span", { class: "dd-usd" }, usd(somme(m), m.agent.usd_inconnu), o.h("small", { text: nf.format(m.agent.appels) + " appels" })),
            o.h("span", { class: "dd-ceo" }, m.ceo.appels ? nf.format(m.ceo.appels) + " passages CEO" : "")),
          o.h("div", { class: "dd-corps" }, cases(o, m.agent, "Agent, exact"))))),
        o.h("p", { class: "rb-note", text: data.notes.join(" ") }));
    };
    rendre();
    fetch("/api/depenses", { credentials: "same-origin", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { erreur: "HTTP " + r.status })).catch(() => ({ erreur: "server unreachable" }))
      .then((d) => { data = d; rendre(); });
    return racine;
  }

  window.DEPDETAIL = { panneau };
})();
