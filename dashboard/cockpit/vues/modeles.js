/* Carte Dépenses de la vue Usage (ex-panneau Modèles, fusionnée avec la ligne OpenRouter de Conso du jour) : trois couches, une ligne, trois postes, tout le détail.
   Chaque modèle d'IA sur 7 jours, avec ses appels, ses tokens, son coût et qui l'utilise.
   Données : bloc `modeles` (donnees/blocs/modeles.py). Deux postes, jamais additionnés : l'abonnement Claude
   (dollars = équivalent API), OpenRouter (violet, coût réel) et Refuseless (turquoise, coût ESTIMÉ au tarif public,
   « non mesuré » quand un modèle n'a pas de tarif, jamais 0 $). Appelé par sante.js : window.MODELES.panneau(d, o). */
(function () {
  "use strict";

  const nf0 = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
  const JOURS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  /* ancienne clé « modèles ouvert » (cockpit.usage.modeles.ouvert.v1) : ignorée, la carte s'ouvre toujours en couche 1 */
  const CLE_COUCHE = "cockpit.usage.depenses.couche.v1";
  const GROUPES = [["topic", "Topics"], ["cron", "Routines"], ["skill", "Skills"], ["appelant", "Callers"]];

  const usd = window.COMMUN.dollars;
  /* Refuseless : aucun journal ne contient de coût, le dollar est une estimation au tarif public */
  const usdRf = (n) => (n == null ? "not measured" : "≈ " + usd(n));
  const somme = (l) => l.reduce((a, b) => a + b, 0);
  const jourLib = (iso) => JOURS[new Date(iso + "T12:00:00Z").getUTCDay()];

  /* hier contre la moyenne des 5 jours d'avant (le dernier jour est celui d'aujourd'hui, incomplet) */
  function ecart(serie) {
    const hier = serie[serie.length - 2] || 0, avant = serie.slice(0, -2);
    const moy = avant.length ? somme(avant) / avant.length : 0;
    return { hier, moy, pct: moy > 0 ? Math.round(((hier - moy) / moy) * 100) : null };
  }

  function puce(o, t, base) {
    if (!t) return null;
    const val = base === "usd" ? usd : o.compact;
    const titre = "Yesterday " + val(t.hier) + " versus " + val(t.moy) + " average for the previous 5 days";
    if (t.pct == null) return t.hier > 0 ? o.h("span", { class: "mo-tend", title: titre, text: "new" }) : null;
    const fort = t.pct >= 50 && (base !== "usd" || t.hier >= 1);
    return o.h("span", { class: "mo-tend" + (fort ? " mo-hausse" : ""), title: titre, text: (t.pct > 0 ? "+" : "") + t.pct + " %" });
  }

  function jours(o, M, m) {
    const val = m.usd_reel || m.usd > 0 ? m.usd_j : m.tok_j;
    const fmt = m.usd_reel || m.usd > 0 ? usd : o.compact;
    const max = Math.max(...val, 1e-9);
    return o.h("div", { class: "mo-jours", role: "img", "aria-label": m.nom + " over 7 days" },
      val.map((v, i) => o.h("div", { class: "mo-j", title: jourLib(M.jours[i]) + " " + M.jours[i].slice(8) + " : " + fmt(v) },
        o.h("i", { style: "height:" + (v > 0 ? Math.max(4, Math.round((v / max) * 100)) : 0) + "%" }),
        o.h("small", { text: jourLib(M.jours[i]) }))));
  }

  function qui(o, m) {
    const rf = m.poste === "refuseless";
    const blocs = GROUPES.filter(([g]) => m.usagers[g] && m.usagers[g].length).map(([g, lib]) =>
      o.h("div", { class: "mo-q" },
        o.h("h4", { text: lib }),
        m.usagers[g].map((u) => o.h("div", { class: "mo-ql", title: u.nom + " : " + o.nombre(u.appels) + " requests, " + o.compact(u.tokens) + " tokens, " + u.part + "% of this model's tokens" },
          o.h("span", { class: "mo-qn", text: u.nom }),
          o.h("span", { class: "mo-qa", text: o.compact(u.appels) }),
          o.h("b", { text: rf ? (m.usd == null ? "n/a" : "≈ " + usd(u.usd)) : usd(u.usd) })))));
    if (blocs.length) return o.h("div", { class: "mo-qui" }, blocs);
    return m.detail ? o.h("p", { class: "mo-liste", text: m.detail.join(" · ") }) : null;
  }

  function ligne(o, M, m, ouvert) {
    const rf = m.poste === "refuseless";
    const part = rf ? (m.usd == null ? M.refuseless.tokens : M.refuseless.usd) : m.poste === "openrouter" ? M.openrouter.usd : M.claude.usd;
    const mesure = rf && m.usd == null ? m.tokens : m.usd;
    const largeur = part > 0 ? Math.max(2, Math.round((mesure / part) * 100)) : 0;
    const base = m.usd_reel || m.usd > 0 ? "usd" : "tokens";
    const flux = [["Input", m.entree], ["Output", m.sortie], ["Cache writes", m.cache_ecrit], ["Cache reads", m.cache_lu]];
    return o.h("details", { class: "mo-m " + (rf ? "mo-rf" : m.poste === "openrouter" ? "mo-or" : "mo-ab"), open: ouvert },
      o.h("summary", {},
        o.h("span", { class: "mo-nom" }, o.h("b", { text: m.nom }),
          o.h("i", { class: "mo-bar", "aria-hidden": "true" }, o.h("u", { style: "width:" + largeur + "%" }))),
        o.h("span", { class: "mo-stats", text: o.nombre(m.appels) + " requests · " + o.compact(m.tokens) + " tokens" }),
        o.h("span", { class: "mo-chiffres" },
          o.h("b", { class: "mo-usd" + (rf && m.usd == null ? " mo-nm" : ""),
            title: rf ? (m.usd == null ? "Cost not measured: no rate is known for this model" : "Estimated at the public Refuseless rate, before invoice verification")
              : m.usd_reel ? "Actual OpenRouter charges" : "Estimated equivalent API cost",
            text: rf ? usdRf(m.usd) : usd(m.usd) }),
          puce(o, m.tendance, base))),
      o.h("div", { class: "mo-det" },
        jours(o, M, m),
        o.h("dl", { class: "mo-flux" }, flux.map(([k, v]) => o.h("div", {}, o.h("dt", { text: k }), o.h("dd", { text: o.compact(v) })))),
        qui(o, m)));
  }

  /* Une section de poste, la même aux couches 2 et 3 : nom, montant, ce que le montant mesure, puis une info par ligne.
     Jamais deux montants du même poste sans dire ce que chacun mesure (voir `infos`). */
  /* Claude est payé par abonnement : le montant qui a un sens est le prix mensuel, pas l'équivalent API */
  let ABO_TXT = "Unverified", ABO_COURT = "Unverified", ABO_NOM = "", T_ABO = "";
  function reglerAbo(M) {
    const a = M && M.claude && M.claude.abonnement;
    // Aucun ancien prix ne survit à un changement de forfait.
    ABO_NOM = a && a.palier || "Account";
    ABO_TXT = ABO_COURT = a && a.palier || "Unverified";
    T_ABO = "Account tier: " + ABO_NOM + ". Billed amount unverified. API equivalent is an estimate.";
  }
  reglerAbo(null);
  function section(o, cls, nom, montant, mesure, titre, infos, ...corps) {
    return o.h("section", { class: "mo-g " + cls },
      o.h("div", { class: "mo-grp" },
        o.h("b", { text: nom }),
        o.h("span", { class: "mo-gtot", title: titre, text: montant }),
        o.h("small", { text: mesure })),
      infos.length ? o.h("ul", { class: "mo-infos" }, infos.map((t) => o.h("li", { text: t }))) : null,
      ...corps);
  }

  /* les 3 plus gros modèles d'un poste (les regroupements « Autres (n) » ne sont pas un modèle) */
  function top3(o, liste, rf) {
    const l = liste.filter((m) => !/^Autres /.test(m.nom))
      .sort((a, b) => (b.usd == null ? -1 : b.usd) - (a.usd == null ? -1 : a.usd) || b.tokens - a.tokens).slice(0, 3);
    return l.length ? o.h("div", { class: "mo-top" }, l.map((m) => o.h("div", { class: "mo-t", title: o.nombre(m.appels) + " requests · " + o.compact(m.tokens) + " tokens" },
      o.h("span", { class: "mo-qn", text: m.nom }),
      o.h("span", { class: "mo-qa", text: o.nombre(m.appels) + " appels" }),
      o.h("b", { text: rf ? usdRf(m.usd) : usd(m.usd) })))) : null;
  }

  function locaux(o, M) {
    if (!M.locaux || !M.locaux.length) return null;
    const go = M.locaux.reduce((a, b) => a + b.go, 0);
    return o.h("details", { class: "mo-m mo-loc" },
      o.h("summary", { title: "Only disk size is available for local models." },
        o.h("span", { class: "mo-nom" }, o.h("b", { text: "Local models" })),
        o.h("span", { class: "mo-stats", text: M.locaux.length + " installed" }),
        o.h("span", { class: "mo-chiffres" }, o.h("b", { class: "mo-usd", text: nf0.format(go) + " Go" }))),
      o.h("div", { class: "mo-det" },
        o.h("div", { class: "mo-qui" }, o.h("div", { class: "mo-q mo-q-large" },
          M.locaux.slice(0, 12).map((l) => o.h("div", { class: "mo-ql" }, o.h("span", { class: "mo-qn", text: l.nom }), o.h("b", { text: l.go.toFixed(1).replace(".", ",") + " Go" })))))));
  }

  function texte(M) {
    const l = M.modeles.map((m) => m.nom + " · " + m.appels + " requests · " + m.tokens + " tokens · " + (m.poste === "refuseless" ? usdRf(m.usd) : usd(m.usd)) + (m.poste === "refuseless" ? " (Refuseless, estimated)" : m.usd_reel ? " (OpenRouter)" : " (API equivalent)"));
    return "Models over " + M.periode_j + " days (" + M.jours[0] + " to " + M.jours[M.jours.length - 1] + ")\n" + l.join("\n");
  }

  function copier(o, M) {
    return o.h("button", {
      type: "button", class: "rb-mini-btn ui-btn mo-copier", text: "Copy", title: "Copy model table",
      on: { click: (e) => {
        const b = e.currentTarget, t = texte(M);
        const fin = () => { b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy"; }, 1600); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(fin, fin);
        else {
          const z = document.createElement("textarea");
          z.value = t; z.style.cssText = "position:fixed;opacity:0";
          document.body.append(z); z.select();
          try { document.execCommand("copy"); } catch (_) { /* rien à faire */ }
          z.remove(); fin();
        }
      } },
    });
  }

  /* Trois couches, un seul bouton (l'en-tête de la carte, 40 px) : 1 une ligne, 2 trois postes, 3 tout le détail.
     L'état est gardé sur l'appareil pour survivre aux redessins de la page. */
  const SUITE = { 1: "Details", 2: "All", 3: "Collapse" };
  const ARIA = { 1: "Spending: show all three categories", 2: "Spending: show full details", 3: "Spending: collapse" };
  function lireCouche() {
    try { const v = +localStorage.getItem(CLE_COUCHE); return v === 2 || v === 3 ? v : 1; } catch (e) { return 1; }
  }
  function garderCouche(v) {
    try { localStorage.setItem(CLE_COUCHE, String(v)); } catch (e) { /* stockage refusé : l'état ne dure que cette page */ }
  }

  const jourLisible = (j) => new Date(j + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  /* `seul` : le détail complet sans couches ni soldes ; la page Usage montre déjà quotas et soldes. */
  function panneau(d, o, det, seul) {
    const B = window.PANNEAUX;
    const pan = (droite, ...corps) => B.panneau(o, "Spending", "mlops", droite, ...corps);
    const pb = o.absent(d, "modeles"), M = d.modeles;
    reglerAbo(M);
    /* « Opus 5.5@ami » -> « Opus 5.5 · Claude Arnaud » : libellé du menu Hermès, jamais un nom de compte en dur */
    const lib = {};
    ((d.menu && d.menu.fournisseurs) || []).forEach((f) => { if (f.compte) lib[f.compte] = f.nom; });
    if (M && M.modeles) M.modeles.forEach((m) => { m.nom = String(m.nom).replace(/@([^@\s]+)$/, (_, c) => " · " + (lib[c] || c)); });
    let racine;
    if (pb || !M || !M.modeles) racine = pan(null, o.vide(pb || "no models in the snapshot"));
    else if (!M.modeles.length) racine = pan(null, o.h("p", { class: "rb-note", text: "No requests in the last 7 days" }));
    else {
      const periode = "7j"; /* vue unique : 7 jours (VJ, 18/11) */
      const historique = d.modeles_historique || null;
      const donnees = periode === "jour" ? historique && historique.jour : M;
      const claude = (donnees ? donnees.modeles : []).filter((m) => m.poste === "claude"), or = (donnees ? donnees.modeles : []).filter((m) => m.poste === "openrouter"), rf = (donnees ? donnees.modeles : []).filter((m) => m.poste === "refuseless");
      const sommeJ = (l) => M.jours.map((_, i) => somme(l.map((m) => m.usd_j[i])));
      const voir = (id) => (det ? det.voulu(id) : true);
      const P = d.postes && d.postes.openrouter ? d.postes : null;
      const q = d.quota && d.quota.sem_pct != null ? d.quota : null;
      const J = periode === "jour" ? (donnees && donnees.jours && donnees.jours[0] || "Day") : M.periode_j + " d";
      const aRf = M.refuseless;
      const rfMontant = "Unverified";

      /* Les deux montants OpenRouter mesurent deux choses : `modeles` = les 7 derniers jours civils (comparable aux deux autres postes),
         `postes` = tout ce qui est facturé depuis la remise à zéro du compteur (la journée du 24/10 incluse, d'où l'écart). */
      const orInfos = () => {
        const l = [];
        if (P) {
          const dep = P.openrouter.depuis ? P.openrouter.depuis.split("-") : null;
          l.push(usd(P.openrouter.total_usd) + " total" + (dep ? " since " + dep[2] + "/" + dep[1] : ""));
          if (!seul && window.SIGNAUX.soldeVisible(P.credit?.reste_usd)) l.push("remaining " + usd(P.credit.reste_usd) + " on the account");
        }
        return l;
      };
      const claudeInfos = () => (q && !seul ? ["Current quotas: " + B.pct1(q.sem_pct) + " of the week · " + B.pct1(q.jour_utilise) + " today"] : []);
      const rfInfos = () => (aRf ? [o.nombre(M.refuseless.appels) + " requests · " + o.compact(M.refuseless.tokens) + " tokens"].concat((!seul && M.refuseless.soldes || []).filter((x) => x.dispo == null || window.SIGNAUX.soldeVisible(x.dispo)).map((x) => "Solde " + x.nom.replace("Refuseless ", "") + " : " + (x.dispo == null ? "illisible" : window.COMMUN.dollars(x.dispo)))) : []);
      const T_CL = "Equivalent API cost of the Claude subscription", T_OR = "OpenRouter request log, unreconciled with the account statement",
        T_RF = M.refuseless && M.refuseless.usd == null ? "Cost not measured for Refuseless requests" : "Estimated at public Refuseless rates, before invoice verification";

      /* couche 2 : une section par poste, 2 infos, 3 modèles */
      const couche2 = o.h("div", { class: "mo-c2" },
        periode === "jour" ? o.h("p", { class: "rb-note", text: "Today's spending is unavailable. Balances are from the latest statements." }) : null,
        section(o, "mo-ab", "Claude", ABO_TXT, "subscription " + ABO_NOM, T_ABO, [ "usage for " + J + ": not billed", ...claudeInfos()], top3(o, claude, false)),
        or.length ? section(o, "mo-or", "OpenRouter", usd(donnees.openrouter.usd), J + " · log, unreconciled", T_OR, [], top3(o, or, false)) : periode === "jour" ? section(o, "mo-or", "OpenRouter", "Unverified", J, T_OR, [], null) : null,
        periode !== "jour" && aRf ? section(o, "mo-rf", "Refuseless", M.refuseless.usd == null ? rfMontant : usdRf(M.refuseless.usd), J + (M.refuseless.usd == null ? "" : " · estimated"), T_RF, rfInfos(), top3(o, rf, true)) : null);

      /* couche 3 : le détail complet, une case par information (briques.js, DETAIL) */
      const jourOr = voir("openrouter") && window.POSTE && P ? window.POSTE.corps(d).filter((e, i, tab) => {
        const t = e.textContent;
        return e.classList.contains("po-graph") || (e.tagName === "H3" && t === "By day" && tab[i + 1] && tab[i + 1].classList.contains("po-graph"));
      }) : [];
      const eC = ecart(sommeJ(claude)), eO = ecart(sommeJ(or));
      const hm = (e) => "hier " + usd(e.hier) + " · moy. " + usd(e.moy);
      const couche3 = o.h("div", { class: "mo-c3" },
        claude.length && voir("par_modele") ? section(o, "mo-ab", "Claude", ABO_TXT, seul ? "" : "subscription " + ABO_NOM, T_ABO, [ "usage for " + J + " : " + usd(M.claude.usd) + " at API rates (not billed)", ...claudeInfos(), hm(eC)],
          claude.map((m, i) => ligne(o, M, m, i === 0 && !seul))) : null,
        voir("par_modele") && (or.length || (M.hors_openrouter && M.hors_openrouter.appels)) ? section(o, "mo-or", "OpenRouter", usd(M.openrouter.usd), J + " · log, unreconciled", T_OR, [...orInfos(), hm(eO)],
          jourOr.length && (!seul || M.openrouter.usd >= 0.1) ? o.h("div", { class: "mo-or-jours" }, jourOr) : null,
          or.map((m) => ligne(o, M, m, false)),
          M.hors_openrouter && M.hors_openrouter.appels ? o.h("div", { class: "mo-hors" },
            o.h("span", { text: "Venice" }),
            o.h("span", { text: o.nombre(M.hors_openrouter.appels) + " requests · " + o.compact(M.hors_openrouter.tokens) + " tokens" }),
            o.h("span", { text: "cost not measured" })) : null) : null,
        periode !== "jour" && aRf && voir("refuseless") ? section(o, "mo-rf", "Refuseless", M.refuseless.usd == null ? rfMontant : usdRf(M.refuseless.usd), J + (M.refuseless.usd == null ? "" : " · estimated"), T_RF, rfInfos(),
          rf.map((m) => ligne(o, M, m, false))) : null,
        locaux(o, M),
        window.DEPDETAIL ? window.DEPDETAIL.panneau(o) : null);

      const methode = o.h("details", { class: "mo-methode" }, o.h("summary", { text: periode === "jour" ? "Today · unverified" : J + " · unverified" }),
          o.h("p", { class: "rb-note", text: periode === "jour" ? "Actual spending unavailable" : "From " + jourLisible(M.jours[0]) + " to " + jourLisible(M.jours[M.jours.length - 1]) + " (UTC days), billing unverified" }));
      if (seul) { racine = pan(null, methode, couche3); racine.classList.add("mo-pan"); return racine; }

      /* couche 1 : une ligne, trois postes, chacun avec ce que son montant est (équivalent, payé, estimé) */
      const tot7 = (f) => {
        const mesures = (M.modeles || []).filter(m => String(m.fournisseur || "").toLowerCase() === f).flatMap(m => m.usd_j || []).filter(Number.isFinite);
        return !mesures.length ? "" : "7 j : " + usd(somme(mesures)) + " estimated";
      };
      const soldesRf = ((aRf && M.refuseless.soldes) || []).filter((x) => window.SIGNAUX.soldeVisible(x.dispo)), soldeRf = soldesRf.length ? soldesRf.reduce((a, x) => a + x.dispo, 0) : null;
      const abonnes = d.abonnements?.comptes || [];
      const maxMensuel = Math.max(0, ...abonnes.filter(a => !a.tiers && Number.isFinite(a.mensuel)).map(a => a.mensuel));
      const poste = (nom, prix, ratio, note, source) => o.h("div", { class: "mo-poste", title: source },
        o.h("span", { class: "mo-poste-nom", text: nom }),
        o.h("span", { class: "mo-poste-trait", "data-absent": ratio == null ? "" : null, "aria-hidden": "true" },
          ratio == null ? null : o.h("i", { style: "width:" + ratio + "%" })),
        o.h("b", { text: prix }), o.h("small", { text: note || "" }));
      const ligne1 = o.h("div", { class: "mo-mensuel" },
        ...abonnes.map((a) => {
          const name = (a.compte && lib[a.compte]) || a.fournisseur;
          const montant = a.tiers ? 0 : Number.isFinite(a.mensuel) && a.mensuel >= 0 ? a.mensuel : null;
          const prix = montant == null ? "Unknown price" : (a.tiers ? "" : "≈ ") + usd(montant) + "/mois";
          const largeur = montant == null ? null : maxMensuel > 0 ? 100 * montant / maxMensuel : 0;
          return poste(name, prix, largeur, a.tiers ? "Third-party account" : "Subscription", d.abonnements.source);
        }));

      const soldeTr = window.SIGNAUX.soldeVisible(d.teamorouter?.solde) ? d.teamorouter.solde : null;
      const libSoldeRf = soldeRf == null ? "Unavailable" : usd(soldeRf) + (soldesRf.length > 1 ? " (" + soldesRf.map((x) => usd(x.dispo)).join(" + ") + ")" : "");
      const sourceRf = "Refuseless key balances above $0.10";
      const sourceTr = soldeTr == null ? "Balance unavailable in this report" : "Provider statement: " + new Date(d.teamorouter.releve * 1000).toLocaleString("en-GB");
      // Une piste sans barre pour un solde : ce n'est pas un prix mensuel et il ne partage donc pas son échelle.
      ligne1.append(
        poste("Refuseless balance", libSoldeRf, null, soldeRf == null ? "" : tot7("refuseless"), sourceRf),
        poste("TeamRouter balance", soldeTr == null ? "Unavailable" : usd(soldeTr), null, soldeTr == null ? "" : tot7("teamorouter"), sourceTr));
      const suite = o.h("span", { class: "mo-suite-t" });
      const bouton = o.h("button", { type: "button", class: "mo-bascule" }, suite, o.h("i", { class: "mo-chev", "aria-hidden": "true" }));
      let n = lireCouche();
      const regler = () => {
        ligne1.hidden = n !== 1;
        couche2.hidden = n !== 2;
        couche3.hidden = n !== 3;
        suite.textContent = SUITE[n];
        const couche = [ligne1, couche2, couche3][n - 1]; couche.id = "mo-couche-" + n;
        bouton.setAttribute("aria-controls", couche.id);
        bouton.setAttribute("aria-expanded", n > 1 ? "true" : "false");
        bouton.setAttribute("aria-label", ARIA[n]);
        racine.dataset.couche = String(n);
      };
      const suivante = () => { n = n === 3 ? 1 : n + 1; garderCouche(n); regler(); };
      bouton.addEventListener("click", (e) => { e.stopPropagation(); suivante(); });
      racine = pan(o.h("span", { class: "mo-droite" }, bouton),
        methode,
        ligne1,
        couche2, couche3);
      racine.dataset.periode = periode;
      /* toucher la carte en couche 1 (la ligne, le titre) suffit aussi pour passer à la couche 2 */
      racine.addEventListener("click", (e) => { if (n === 1 && !e.target.closest("button, details")) suivante(); });
      regler();
    }
    racine.classList.add("mo-pan");
    return racine;
  }

  window.MODELES = { panneau };
})();
