/* Panneaux partagés : la même carte, la même courbe et la même liste de recos pour Usage, Santé et les jours passés. */
(function () {
  "use strict";

  const IC = { mlops: [window.QG_ICONES.puce, window.QG_ICONES.broches], };

  function panneau(o, titre, ico, droite, ...corps) {
    return o.h("section", { class: "rb-pan" },
      o.h("div", { class: "rb-pan-tete" }, o.h("b", {}, ico ? o.icone(IC[ico] || o.ICONES[ico] || ico) : null, titre), droite || null),
      ...corps);
  }

  // Une reco à faire se lance d'ici : « Appliquer » pour les corrections sûres (l'agent modifie, ne commit rien),
  // « Décider » quand VJ doit trancher (l'agent propose). Le serveur relit la reco : le navigateur n'envoie que son id.
  const MODES = {
    appliquer: { bouton: "Apply", question: "Apply this recommendation?", agent: "corrige les fichiers, ne commit rien" },
    decider: { bouton: "Decide", question: "Prepare the decision?", agent: "propose 2 ou 3 options, ne modifie rien" },
  };
  function lancerReco(r, d, o, decl) {
    const m = MODES[r.mode];
    o.ouvrirLancement({
      id: "reco:" + r.id, nom: r.titre, titre: r.titre, question: m.question, chemin: "/reco",
      modeles: [], efforts: [],
      lignes: [["Recommendation", r.titre], ["L'agent", m.agent]],
      corps: (c) => ({ action: "lancer", id: r.id, modele: c.modele, effort: c.effort }),
      apres: (j) => { r.lance = j.id || true; },
    }, decl, "confirmer");
  }
  function ecarterReco(r, d, o, decl, note, btn) {
    if (!o.RELAIS) { note.className = "rb-note ko"; note.textContent = "This action requires a live API."; return; }
    btn.disabled = true; note.className = "rb-note"; note.textContent = "Envoi…";
    fetch(o.RELAIS + "/reco", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ecarter", id: r.id }) })
      .then((rep) => rep.json().catch(() => ({})).then((j) => ({ rep, j })))
      .then(({ rep, j }) => {
        if (rep.ok && j.ok !== false) { r.statut = "ecartee"; r.mode = null; ouvrirRecos(d, o, decl); return; }
        btn.disabled = false; note.className = "rb-note ko";
        note.textContent = rep.status === 401 ? "Session expired. Sign in to the dashboard again." : "Rejected: " + (j.erreur || "HTTP " + rep.status);
      })
      .catch((e) => { btn.disabled = false; note.className = "rb-note ko"; note.textContent = "Could not reach the server: " + e.message; });
  }

  function ouvrirRecos(d, o, decl) {
    const R = d.recos || [];
    const lib = { a_faire: "to do", ouverte: "to do", faite: "faite", fait: "faite", ecartee: "dismissed", skip: "dismissed" };
    const actions = (r) => {
      if (!r.id || !/a_faire|ouverte/.test(r.statut || "")) return null;
      const note = o.h("p", { class: "rb-note", "aria-live": "polite" });
      if (r.lance) note.textContent = "Agent started" + (r.lance !== true ? " : " + r.lance : "") + ". The report will appear in H3 Deck.";
      const ecarter = o.h("button", { type: "button", class: "rb-reco-b ui-btn", text: "Dismiss", title: "Don't suggest this again" });
      ecarter.addEventListener("click", () => ecarterReco(r, d, o, decl, note, ecarter));
      const m = MODES[r.mode];
      const go = m && !r.lance ? o.h("button", { type: "button", class: "rb-reco-b ui-btn fort", text: m.bouton, title: m.agent,
        on: { click: (e) => lancerReco(r, d, o, e.currentTarget) } }) : null;
      return [o.h("div", { class: "rb-reco-act" }, go, ecarter), note];
    };
    o.ouvrirPanneau("Recos · " + R.length, R.length ? o.h("div", { class: "rb-liste" }, R.map((r) => o.h("div", { class: "rb-reco" },
      o.h("div", { class: "rb-reco-l" }, o.h("b", { text: r.titre }), o.h("span", { class: "rb-statut " + (/fait/.test(r.statut || "") ? "" : "next"), text: lib[r.statut] || r.statut || "" })),
      o.h("small", { text: [r.source, r.date ? o.rel(r.date) : null].filter(Boolean).join(" · ") }),
      r.detail ? o.h("p", { class: "rb-desc", text: r.detail }) : null,
      actions(r))))
      : o.vide(o.absent(d, "recos") || "no pending recommendations"), decl);
  }


  const pct1 = (x) => (x == null ? "?" : (Math.round(x * 10) / 10).toString().replace(".", ",") + " %");
  const NS = "http://www.w3.org/2000/svg";
  function svgEl(tag, attrs, cls) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (cls) e.setAttribute("class", cls);
    return e;
  }
  /* courbe du jour : % de la semaine consommé depuis minuit, heure par heure ; tirets = budget et fin estimée */
  function courbeConso(q, quand, haut) {
    const W = 300, H = haut || 34, pts = q.courbe || [];
    if (pts.length < 2) return null;
    const last = pts[pts.length - 1][1];
    const bud = q.jour_budget > 0 ? q.jour_budget : null;   // un jour passé n'a pas de budget relevé : pas de ligne
    const ymax = Math.max(bud ? bud * 1.25 : 0, (q.fin || 0) * 1.1, last * 1.1, 5);
    const X = (h) => (h / 24) * W, Y = (v) => H - (v / ymax) * H;
    const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + (H + 14), class: "rb-courbe", role: "img",
      "aria-label": "Consommation " + (quand || "d'aujourd'hui") + " heure par heure" + (bud ? ", budget " + pct1(bud) : "") });
    for (const h of [0, 6, 12, 18, 24]) {
      svg.appendChild(svgEl("line", { x1: X(h), x2: X(h), y1: 0, y2: H }, "cc-grille"));
      const t = svgEl("text", { x: Math.min(Math.max(X(h), 8), W - 8), y: H + 12 }, "cc-h");
      t.textContent = h + " h"; svg.appendChild(t);
    }
    if (bud) {
      const yb = Y(bud);
      svg.appendChild(svgEl("line", { x1: 0, x2: W, y1: yb, y2: yb }, "cc-budget"));
    }
    const aire = pts.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1)).join(" ");
    const x0 = X(pts[0][0]).toFixed(1), x1 = X(pts[pts.length - 1][0]).toFixed(1);
    svg.appendChild(svgEl("path", { d: aire + " L" + x1 + " " + H + " L" + x0 + " " + H + " Z" }, "cc-aire"));
    svg.appendChild(svgEl("path", { d: aire }, "cc-ligne"));
    if (q.fin != null && q.type && q.type.length === 24) {
      let d = "M" + x1 + " " + Y(last).toFixed(1);
      for (let h = Math.ceil(q.h_now || 0); h <= 24; h++) {
        const v = Math.max(last, q.fin * (h === 24 ? 1 : q.type[h - 1]));
        d += " L" + X(h).toFixed(1) + " " + Y(v).toFixed(1);
      }
      svg.appendChild(svgEl("path", { d }, "cc-proj"));
    }
    svg.appendChild(svgEl("circle", { cx: x1, cy: Y(last), r: 3.2 }, "cc-point"));
    return svg;
  }
  /* DEPUIS LA VEILLE : ce qui a bougé un jour passé (`jours.liste[AAAA-MM-JJ]`, voir historique.py).
     Une donnée sans relevé dit « pas de relevé ce jour-là », jamais un chiffre reconstitué. */
  function panVeille(o, passe) {
    const H = passe && passe.depuis_hier, titre = "Since yesterday";
    if (!H) return panneau(o, titre, "horloge", null, o.h("p", { class: "rb-note", text: "no report for that day" }));
    const A = H.aujourdhui || {}, E = H.ecarts || {};
    const noms = (l) => l.slice(0, 3).join(", ") + (l.length > 3 ? " +" + (l.length - 3) : "");
    const signe = (n, a) => (n > a ? "+" : n < a ? "-" : "=") + (n !== a ? Math.abs(n - a) : "");
    const ligne = (pt, lib, sous, droite) => o.h("div", { class: "rb-ligne" },
      o.h("span", { class: "rb-pt " + pt }),
      o.h("span", { class: "rb-txt" }, o.h("b", { text: lib }), sous ? o.h("small", { text: sous }) : null),
      o.h("span", { class: "rb-quand", text: droite }));
    const SUIVIS = [
      ["skills_ratees", "Incorrectly triggered skills", "fix the description"],
      ["skills_corrigees", "Fixed skills", "review skill"],
      ["routines_ko", "Failing tasks", "view list"],
      ["systemes_ko", "Failing automated checks", "view list"],
      ["externes_ko", "Failures on other machines", "view list"],
    ];
    const rangs = [];
    if (!H.aujourdhui) rangs.push(ligne("off", "no report for that day", "", ""));
    else for (const [k, lib, geste] of SUIVIS) {
      const v = A[k];
      if (v == null) { rangs.push(ligne("off", lib, "no report for that day", "?")); continue; }
      const e = E[k];
      if (e) {
        const bouge = e.entrees.length || e.sorties.length;
        if (!bouge && !e.n) continue;                       // 0 la veille, 0 ce jour-là : rien à dire
        const sous = [e.entrees.length ? "entered the report: " + noms(e.entrees) : "", e.sorties.length ? "left the report: " + noms(e.sorties) : ""]
          .filter(Boolean).join(" · ") || "unchanged: " + noms(v) + " · " + geste;
        rangs.push(ligne(e.entrees.length ? "ko" : e.n ? "warn" : "ok", lib + " · " + e.n, sous, bouge ? signe(e.n, e.avant) : "="));
      } else if (v.length) rangs.push(ligne("warn", lib + " · " + v.length, noms(v) + " · " + geste, ""));
    }
    const dm = E.skills_dormantes;
    if (A.skills_dormantes != null) rangs.push(ligne("off", "Dormant skills · " + A.skills_dormantes, "deletion requires your approval", dm ? signe(dm.n, dm.avant) : ""));
    if (!rangs.length) rangs.push(ligne("ok", "No failures", "no action needed", ""));
    const pl = (n, m) => n + " " + m + (n > 1 ? "s" : "");
    const mots = (x) => [x.creation && pl(x.creation, "creation"), x.modification && pl(x.modification, "modification"),
      x.suppression && pl(x.suppression, "suppression")].filter(Boolean).join(", ");
    const ev = (H.evenements || []).filter((x) => x.creation + x.modification + x.suppression);
    return panneau(o, titre, "horloge", H.aujourdhui ? o.h("span", { text: H.hier ? "vs " + H.hier.slice(8) + "/" + H.hier.slice(5, 7) : "first report" }) : null,
      o.h("div", { class: "rb-liste" }, rangs),
      ev.length ? o.h("div", { class: "rb-mini-t rb-hier-t", text: "Changed that day" }) : null,
      ev.length ? o.h("div", { class: "rb-liste" }, ev.slice(0, 4).map((x) => ligne("o", x.nom + " · " + mots(x), x.titres.join(", "), ""))) : null);
  }

  window.PANNEAUX = { panVeille, ouvrirRecos, panneau, courbeConso, pct1 };
})();
