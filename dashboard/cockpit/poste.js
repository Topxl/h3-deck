/* Postes de dépense : "Abonnement Claude" (proxy) contre "OpenRouter" (clé facturée à part).
   Deux postes qui ne s'additionnent jamais : l'abonnement se mesure en tokens (le dollar y est un équivalent API),
   OpenRouter se mesure en dollars réellement facturés. Source : le bloc `postes` de l'instantané (backend : donnees/blocs/postes.py). */
(function () {
  "use strict";
  const LIB = { abonnement: "Claude subscription", openrouter: "OpenRouter (billed separately)" };
  const COURT = { abonnement: "Subscription", openrouter: "OpenRouter" };
  const nf = new Intl.NumberFormat("en-GB");

  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = String(txt).replace(/[\u2013\u2014]/g, "-");
    return e;
  }
  const compact = (n) => {
    if (n == null) return "?";
    const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toFixed(1).replace(".", ",") + " G";
    if (a >= 1e6) return (n / 1e6).toFixed(1).replace(".", ",") + " M";
    if (a >= 1e3) return (n / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(".", ",") + " k";
    return String(Math.round(n));
  };
  const usd = window.COMMUN.dollars;

  /* petite pastille qui nomme le poste d'une ligne de coût */
  function pastille(poste) {
    const p = poste === "openrouter" ? "openrouter" : "abonnement";
    const e = el("span", "po-pastille po-p-" + p, COURT[p]);
    e.title = LIB[p];
    return e;
  }

  /* libellé de la période : "depuis le 24/10" après une remise à zéro, sinon "7 j" */
  function periode(o) {
    if (o.depuis) { const [, m, j] = o.depuis.split("-"); return "since " + j + "/" + m; }
    return o.periode_j + " j";
  }

  /* colonnes par jour sur n jours, jour courant à droite : l'évolution d'un coup d'œil */
  function graphJours(par_jour, n) {
    const par = {}; for (const j of par_jour) par[j.jour] = j.usd;
    const jours = [];
    for (let k = n - 1; k >= 0; k--) { const d = new Date(Date.now() - k * 86400000); jours.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0")); }
    const max = Math.max(1e-9, ...jours.map((d) => par[d] || 0));
    const g = el("div", "po-graph");
    const haut = el("div", "po-g-max", usd(max));
    const cols = el("div", "po-g-cols");
    jours.forEach((d, k) => {
      const v = par[d] || 0;
      const c = el("span", "po-g-col" + (k === n - 1 ? " po-g-auj" : "") + (v ? "" : " po-g-vide"));
      const i = el("i"); i.style.height = v ? Math.max(4, 100 * v / max).toFixed(1) + "%" : "";
      c.title = d.slice(8) + "/" + d.slice(5, 7) + " : " + usd(v);
      c.appendChild(i); cols.appendChild(c);
    });
    const bas = el("div", "po-g-bas");
    bas.append(el("span", null, jours[0].slice(8) + "/" + jours[0].slice(5, 7)), el("span", null, "aujourd'hui"));
    g.append(haut, cols, bas);
    return g;
  }

  /* panneau court : facturé, par modèle, par jour, crédit restant. Le reste n'aide à aucune décision. */
  function corpsOpenRouter(P) {
    const o = P.openrouter, c = P.credit;
    const corps = [];
    const kv = el("dl", "rb-kv");
    const ligne = (k, v) => { const d = el("div"); d.append(el("dt", null, k), el("dd", null, v)); kv.appendChild(d); };
    ligne("Billed", usd(o.total_usd));
    if (o.depuis) ligne("Since", periode(o).replace("since ", ""));
    if (c) ligne("Remaining balance", usd(c.reste_usd) + " of " + usd(c.total_usd));
    corps.push(kv);
    if (o.modeles.length) {
      corps.push(el("h3", null, "By model"));
      const liste = el("div", "po-modeles");
      for (const m of o.modeles) {
        const l = el("div", "po-modele");
        l.append(el("span", "po-m-nom", m.modele), el("span", "po-m-usd", usd(m.usd)));
        liste.appendChild(l);
      }
      corps.push(liste);
    }
    if (o.par_jour && o.par_jour.length) {
      corps.push(el("h3", null, "By day"));
      corps.push(graphJours(o.par_jour, 14));
    }
    if (!o.modeles.length) corps.push(el("p", "rb-note", "No billed requests since the reset."));
    return corps;
  }
  function detailOpenRouter(P, outils) { outils.ouvrirPanneau("OpenRouter", corpsOpenRouter(P)); }
  /* même contenu, à plat dans une carte (détail de la page Usage) ; null si le bloc `postes` manque */
  function corps(donnees) {
    const P = donnees && donnees.postes;
    return P && P.openrouter ? corpsOpenRouter(P) : null;
  }

  /* bande des totaux, une cellule par poste, jamais additionnés */
  function bande(donnees, outils) {
    const P = donnees && donnees.postes;
    const b = el("div", "po-bande");
    if (!P || !P.openrouter || !P.abonnement) {
      b.appendChild(el("p", "rb-note", "missing data: the report has no spending categories yet"));
      return b;
    }
    const a = P.abonnement, o = P.openrouter;
    const ca = el("div", "po-cell po-abonnement");
    ca.append(el("div", "po-c-nom", LIB.abonnement + " · " + P.periode_j + " j"),
      el("div", "po-c-gros", compact(a.tokens) + " tok"),
      el("div", "po-c-sous", "≈ " + usd(a.usd_equivalent) + " API equivalent"));
    ca.title = a.source;
    const co = el("button", "po-cell po-openrouter");
    co.type = "button";
    co.append(el("div", "po-c-nom", LIB.openrouter + " · " + periode(o)),
      el("div", "po-c-gros", usd(o.total_usd) + " billed"),
      el("div", "po-c-sous", compact(o.total_tokens) + " tokens · details"));
    co.title = "Actual charges for the OpenRouter key. Tap for a model breakdown.";
    co.addEventListener("click", () => detailOpenRouter(P, outils));
    ca.title = "The subscription figure estimates equivalent API costs. The two categories are counted separately.";
    b.append(ca, co);
    return b;
  }

  /* puce de l'accueil, sur 1 ligne : coût 7 j et crédit restant, un clic ouvre le détail.
     Pas de contour : le chevron dit qu'on peut toucher (retour VJ du 24/10) */
  function puce(donnees, outils) {
    const P = donnees && donnees.postes;
    const b = el("button", "po-puce");
    b.type = "button";
    const sep = () => el("span", "po-pu-sep", "·");
    if (!P || !P.openrouter) {
      b.append(el("span", "po-pu-nom", "OpenRouter"), sep(), el("span", "po-pu-val", "data unavailable"));
      b.disabled = true;
      return b;
    }
    const o = P.openrouter, c = P.credit;
    const bas = c && c.reste_usd < 10;
    if (bas) b.classList.add("po-bas");
    const chev = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    chev.setAttribute("viewBox", "0 0 24 24");
    chev.setAttribute("aria-hidden", "true");
    chev.classList.add("po-pu-chev");
    const tr = document.createElementNS("http://www.w3.org/2000/svg", "path");
    tr.setAttribute("d", window.QG_ICONES.replier);
    chev.append(tr);
    b.append(el("span", "po-pu-pt"), el("span", "po-pu-nom", "OpenRouter"), sep(),
      el("span", "po-pu-val", usd(o.total_usd) + (o.depuis ? "" : " in " + periode(o))), sep(),
      el("span", "po-pu-reste", c ? "remaining " + usd(c.reste_usd) : "reste ?"), chev);
    b.title = "OpenRouter billed cost (" + periode(o) + ") and remaining credit. Tap for details.";
    b.addEventListener("click", () => detailOpenRouter(P, outils));
    return b;
  }

  window.POSTE = { LIB, COURT, pastille, bande, puce, corps, usd, compact };
})();
