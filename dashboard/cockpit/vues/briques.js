/* Réglage des briques, commun à Santé, Activité et Usage : une seule implémentation du « afficher / masquer ».
   Chaque page garde sa propre clé de stockage (cockpit.usage.briques.v1), gardée sur l'appareil.
   Un réglage absent, illisible ou périmé ne casse rien : une brique sans choix reprend son `defaut`. */
(function () {
  "use strict";

  function lire(cle) {
    try {
      const p = JSON.parse(localStorage.getItem(cle));
      return p && typeof p === "object" && !Array.isArray(p) ? p : {};
    } catch (e) { return {}; }
  }
  function ecrire(cle, p) {
    try { localStorage.setItem(cle, JSON.stringify(p)); return true; } catch (e) { return false; }
  }
  const sur = (prefs, b) => (b.id in prefs ? !!prefs[b.id] : b.defaut !== false);
  const jourLocal = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const hh = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
  const semaine = new Intl.DateTimeFormat("en-GB", { weekday: "short" });
  function dateProche(d, maintenant) {
    const j = jourLocal(maintenant), demain = new Date(j); demain.setDate(j.getDate() + 1);
    return (jourLocal(d).getTime() === j.getTime() ? "" : jourLocal(d).getTime() === demain.getTime() ? "demain " : semaine.format(d) + " ") + hh.format(d);
  }
  function chrono(o, { titre, debut, fin, maintenant, passages, ouvrir, jours = true, compacte = false }) {
    const pct = t => Math.max(0, Math.min(100, 100 * (t - debut) / (fin - debut)));
    const dates = passages.filter(p => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
    const echelle = o.h("div", { class: "signal-axe" });
    const rail = o.h("div", { class: "signal-rail", "aria-hidden": "true" });
    for (const x of compacte ? [0, 50, 100] : [0, 25, 50, 75, 100]) {
      const d = new Date(+debut + (fin - debut) * x / 100);
      echelle.append(o.h("span", { class: "signal-graduation", style: "--x:" + x + "%" }, compacte && x === 100 ? "24:00" : hh.format(d)));
    }
    const groupes = new Map();
    for (const p of dates) {
      if (p.t < +debut || p.t >= +fin) continue;
      const heure = Math.floor(pct(p.t) * 24 / 100);
      if (!groupes.has(heure)) groupes.set(heure, []);
      groupes.get(heure).push(p);
      rail.append(o.h("i", { class: "signal-instant", "data-ton": p.ton, style: "--x:" + pct(p.t) + "%" }));
    }
    if (+maintenant >= +debut && +maintenant <= +fin) rail.append(o.h("i", { class: "signal-maintenant", style: "--x:" + pct(+maintenant) + "%" }));
    const listes = o.h("div", { class: "signal-passages" });
    for (const lot of groupes.values()) {
      const nom = hh.format(lot[0].t);
      const enfants = lot.map(p => o.h("button", { type: "button", "data-passage": p.id, class: "signal-passage",
        "aria-label": [dateProche(new Date(p.t), maintenant), p.nom, p.etat].filter(Boolean).join(", "), on: { click: e => ouvrir(p, e.currentTarget) } },
        window.SIGNAUX.noeud(o, p.ton), lot.length > 1 ? hh.format(p.t) + " " : "", p.nom, o.h("small", { class: "signal-etat", text: p.etat })));
      const sombre = lot.every(p => p.ton !== "bloque");
      const prochain = jours && lot[0] === dates.find(p => p.t >= +maintenant);
      const item = o.h("details", { class: "signal-lot", "data-ton": sombre ? "" : "bloque" }, o.h("summary", {}, prochain ? "Next: " : "", nom, lot.length > 1 ? " · " + lot.length : ""), ...enfants);
      listes.append(item);
    }
    const suivants = dates.filter(p => p.t >= +fin);
    const detail = compacte ? o.h("details", { class: "signal-details" }, o.h("summary", {}, "Runs"), listes) : listes;
    return o.h("section", { class: "signal-chrono", "aria-label": titre },
      o.h("div", { class: "signal-moment" }, o.h("b", {}, titre), o.h("span", {}, (compacte ? "" : "Now ") + hh.format(maintenant))),
      echelle, rail,
      groupes.size ? detail : o.h("p", { class: "signal-aucun" }, "No known runs"),
      jours && suivants.length ? o.h("details", { class: "signal-suites" }, o.h("summary", {}, "Following days · " + suivants.length),
        ...suivants.map(p => o.h("button", { type: "button", class: "signal-passage", "aria-label": dateProche(new Date(p.t), maintenant) + ", " + p.nom + ", " + p.etat, on: { click: e => ouvrir(p, e.currentTarget) } }, dateProche(new Date(p.t), maintenant) + " · " + p.nom))) : null);
  }
  window.SIGNAUX = Object.freeze({
    chrono, dateProche, jourLocal,
    soldeVisible: (usd) => Number.isFinite(usd) && usd > 0.10,
    pastille: (o, ton) => o.h("span", { class: "rb-pt " + ton, "aria-hidden": "true" }),
    noeud: (o, ton) => o.h("span", { class: "signal-noeud", "data-ton": ton, "aria-hidden": "true" }),
    jauge: (o, valeur, nom, ton = "") => Number.isFinite(valeur)
      ? o.h("span", { class: "rb-jauge signal-jauge " + ton, role: "meter", "aria-label": nom, "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.max(0, Math.min(100, valeur))), "aria-valuetext": valeur + " %" }, o.h("i", { style: "width:" + Math.max(0, Math.min(100, valeur)) + "%" }))
      : null,
  });

  /* une ligne du réglage : nom, description, interrupteur. `prise` ajoute la poignée (glisser pour déplacer) */
  function ligne(o, { id, lib, desc, on, quand, prise }) {
    const l = o.h("label", { class: "rb-perso-ligne" + (prise ? " rb-perso-rang" : "") + (on ? " on" : "") },
      prise ? o.h("span", { class: "rb-perso-prise", "aria-hidden": "true", title: "Press and hold, then drag to move" }) : null,
      o.h("span", { class: "rb-perso-txt" }, o.h("b", { text: lib }), o.h("small", { text: desc })),
      o.h("input", { type: "checkbox", class: "ui-bascule", role: "switch", checked: on, on: { change: (e) => quand(e.target.checked) } }));
    l.dataset.id = id;
    return l;
  }

  /* panneau de réglage à plat (sans glisser-déposer) : une ligne par brique.
     `change(prefs)` est appelé après chaque choix, une fois le réglage gardé. */
  function reglage(o, { titre, note, cle, briques, change, decl, extra }) {
    let prefs = lire(cle);
    const etat = o.h("p", { class: "rb-note", text: "" });
    const liste = o.h("div", { class: "rb-perso-liste" });
    const historique = [];
    const annuler = o.h("button", {type:"button", class:"cap-act ui-btn calme", text:"Cancel", hidden:true,
      on:{click:() => {
        if (!historique.length) return;
        prefs = historique.pop();
        garder();
        dessiner();
      }}});
    function modifier(nouveau) {
      historique.push(prefs);
      prefs = nouveau;
      garder();
    }
    const garder = () => {
      annuler.hidden = !historique.length;
      etat.textContent = ecrire(cle, prefs) ? "" : "Setting not saved. The browser blocked local storage.";
      change(prefs);
    };
    const dessiner = () => liste.replaceChildren(...briques.map((b) => ligne(o, {
      id: b.id, lib: b.lib, desc: b.desc, on: sur(prefs, b),
      quand: (v) => { modifier({ ...prefs, [b.id]: v }); liste.querySelector('[data-id="' + CSS.escape(b.id) + '"]').classList.toggle("on", v); },
    })));
    dessiner();
    const mettre = (v) => { modifier({ ...prefs, ...v }); };
    const restaurer = o.h("button", { type: "button", class: "cap-act ui-btn", text: "Show all",
      on: { click: () => { modifier({}); dessiner(); } } });
    annuler.prepend(COMMUN.pictogramme("annuler"));
    restaurer.prepend(COMMUN.pictogramme("oeil"));
    o.ouvrirPanneau(titre, [
      o.h("p", { class: "rb-note", text: note }), liste, etat,
      o.h("div", { class: "rb-perso-outils" }, extra ? extra(o, prefs, mettre) : null, annuler, restaurer)], decl);
  }

  /* DÉTAIL de la page Usage : chaque carte reste simple et s'ouvre au clic sur un détail complet. Le réglage `cockpit.usage.detail.v1`
     garde une case par information (tout coché par défaut, comme les briques) ; l'état ouvert / fermé de chaque carte est gardé
     à part, et une carte sans choix s'ouvre repliée. `surChangement` est posé par la page Usage pour se redessiner. */
  const DETAIL = {
    CLE: "cockpit.usage.detail.v1",
    CLE_OUVERT: "cockpit.usage.detail.ouvert.v1",
    ITEMS: [
      { id: "jauges", lib: "Gauges", desc: "Today's usage: daily and weekly totals with the current pace" },
      { id: "courbe", lib: "Daily chart", desc: "Today's usage: 24-hour total, budget line, and estimated end" },
      { id: "moyenne", lib: "Daily average", desc: "Today's usage: daily average for the week" },
      { id: "age", lib: "Report age", desc: "Today's usage: minutes since the quota was checked" },
      { id: "precis", lib: "Exact figures", desc: "Today's usage: estimated end, pace, five-hour window, and reset" },
      { id: "categories", lib: "Usage categories", desc: "Today's usage: sources and distribution over 7 days" },
      { id: "openrouter", lib: "Spending: OpenRouter by day", desc: "Expanded spending: daily OpenRouter spending chart" },
      { id: "hier", lib: "Since yesterday: entries", desc: "Since yesterday: each topic, its names, and the next action" },
      { id: "hier_evt", lib: "Since yesterday: changes", desc: "Since yesterday: what was created, updated, or deleted in 24 hours" },
      { id: "par_modele", lib: "Spending: by model", desc: "Expanded spending: requests, tokens, and cost for each Claude and OpenRouter model" },
      { id: "refuseless", lib: "Spending: Refuseless", desc: "Expanded spending: estimated cost for each Refuseless model at public rates" },
    ],
    surChangement: null,
    voulu(id) {
      const b = this.ITEMS.find((x) => x.id === id);
      return sur(lire(this.CLE), b || { id, defaut: true });
    },
    ouvert(carte) { return lire(this.CLE_OUVERT)[carte] === true; },
    ouvrir(carte, v) { ecrire(this.CLE_OUVERT, { ...lire(this.CLE_OUVERT), [carte]: !!v }); },
    /* panneau « Choisir » : une case par information. Le changement redessine la page, l'ouverture des cartes est gardée. */
    choisir(o, decl) {
      reglage(o, {
        titre: "Choose which details to display", cle: this.CLE, briques: this.ITEMS, decl,
        note: "These settings apply to the expanded view on this device.",
        change: () => { if (typeof this.surChangement === "function") this.surChangement(); },
      });
    },
    /* bouton « Choisir » du pied de détail, 40 px */
    boutonChoisir(o) {
      const b = o.h("button", { type: "button", class: "rb-choisir ui-btn", text: "Choose", title: "Choose which details to display",
        on: { click: () => this.choisir(o, b) } });
      return b;
    },
  };

  window.BRIQUES = { lire, ecrire, sur, ligne, reglage, DETAIL };
})();
