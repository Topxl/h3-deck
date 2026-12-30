/* Carte « Où part la conso » de la page Usage : tokens de Claude Code sur 7 jours, par gros projet,
   coupés en deux : toi au clavier (session de 3 messages tapés ou plus) et l'automatique (routines, appels Hermès, agents).
   Données : bloc `conso_projets` (donnees/blocs/conso_projets.py). Appelé par sante.js : window.CONSOPROJETS.panneau(d, o). */
(function () {
  "use strict";

  function panneau(d, o) {
    const B = window.PANNEAUX;
    const C = d.conso_projets;
    const bureau = matchMedia("(min-width:1100px)").matches;
    const pan = (droite, ...corps) => bureau ? o.h("div", { class: "rb-pan cp-panneau" }, ...corps) : B.panneau(o, "Where usage goes", "horloge", droite, ...corps);
    if (!C || !Array.isArray(C.projets)) return pan(null, o.vide(o.absent(d, "conso_projets") || "no project usage report"));
    const total = C.manuel + C.auto;
    if (!total) return pan(null, o.h("p", { class: "rb-note", text: "No sessions in " + C.periode_j + " jours" }));
    const max = Math.max(...C.projets.map((r) => r.manuel + r.auto));
    const pct = (x) => Math.round((100 * x) / total);
    const ligne = (r) => {
      const t = r.manuel + r.auto;
      return o.h("div", { class: "cp-ligne", title: r.nom + " : toi " + o.compact(r.manuel) + " tokens, automatique " + o.compact(r.auto) },
        o.h("div", { class: "cp-haut" }, o.h("span", { class: "cp-nom", text: r.nom }), o.h("b", { text: o.compact(t) })),
        o.h("div", { class: "cp-barre", role: "img", "aria-label": r.nom + " : " + o.compact(r.manuel) + " tokens au clavier, " + o.compact(r.auto) + " automatiques" },
          o.h("i", { class: "cp-m", style: "width:" + (100 * r.manuel) / max + "%" }),
          o.h("i", { class: "cp-a", style: "width:" + (100 * r.auto) / max + "%" })));
    };
    const ligneAvecDetail = (r) => {
      if (!r.detail?.length) return ligne(r);
      return o.h("details", { class: "cp-methode" }, o.h("summary", {}, ligne(r)),
        ...r.detail.map(s => o.h("p", { class: "rb-note", text: s.nom + " · " + o.compact(s.manuel + s.auto) + " tokens" })));
    };
    const legende = o.h("div", { class: "cp-leg" },
      o.h("span", {}, o.h("i", { class: "cp-m" }), " Toi " + pct(C.manuel) + " %"),
      o.h("span", {}, o.h("i", { class: "cp-a" }), " Automatique " + pct(C.auto) + " %"));
    const periode = o.h("span", { class: "rb-pied", text: C.periode_j + " j · " + o.compact(total) });
    if (bureau) legende.prepend(periode);
    return pan(bureau ? null : periode, legende,
      o.h("div", { class: "cp-liste" }, C.projets.map(ligneAvecDetail)),
      o.h("details", { class: "cp-methode" }, o.h("summary", { text: "Method" }), o.h("p", { class: "rb-note", text: "Uncached input and output tokens. You counts sessions where you send at least 3 messages." })));
  }

  window.CONSOPROJETS = { panneau };
})();
