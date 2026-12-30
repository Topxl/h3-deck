/* Cockpit v6 : la coquille. Charge l'instantané, monte une vue par onglet, ouvre la fiche d'une skill.
   Les vues vivent dans vues/*.js et s'enregistrent dans window.VUES (contrat : CONTRAT.md). */
(function () {
  "use strict";
  window.VUES = window.VUES || {};

  const AGENTS = { h: "Hermes", c: "Claude Code", p: "Shared" };
  const LIB_ETAT = { ko: "Needs attention", warn: "Watch", ok: "Healthy", off: "Not loaded in the past 30 days" };
  const ORDRE = ["sante", "conso", "carte", "taches", "skills", "lanceur"];
  const API = document.body.dataset.api ?? "/api";   // "" sur le Pi : pas d'API vivante
  const RELAIS = document.body.dataset.relais ?? API;   // actions (lancer, recos) : relayées par le Pi vers vj-1
  const S = { donnees: null, vue: null, nom: null, filtre: null, env: null };

  /* ---------------------------------------------------------------- outils */

  const nf = new Intl.NumberFormat("en-GB");
  const nombre = (n) => (n == null ? "?" : nf.format(Math.round(n)));
  function maintenant() {
    const c = S.donnees && S.donnees.cockpit;
    return (c && c.maintenant) || (S.donnees && S.donnees.genere) || Date.now() / 1000;
  }
  const { compact } = window.COMMUN;
  const rel = (ts) => COMMUN.relatif(ts, "unknown date", maintenant());
  function dateLongue(ts) {
    return new Date(ts * 1000).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }
  const recente = (s) => !!(s && s.q && maintenant() - s.q < 7 * 86400);
  const famille = (s) => (s && s.fa) || "perso";
  const reduit = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* couleur d'un jeton pour un canvas ; alpha facultatif (jetons pleins seulement) */
  function couleur(nom, alpha) {
    const c = getComputedStyle(document.body).getPropertyValue("--" + nom).trim() || "gray";
    if (alpha == null) return c;
    const n = parseInt(c.slice(1), 16);
    return "rgba(" + [n >> 16 & 255, n >> 8 & 255, n & 255, alpha].join(",") + ")";
  }

  // h("div", {class: "x", text: "..."}, enfant, ...) : petit constructeur DOM, jamais de HTML en texte
  // aucun tiret long à l'écran, même venu des données (règle de VJ)
  const sansTiret = (s) => String(s).replace(/\s*[\u2013\u2014]\s*/g, " · ");
  function h(tag, attrs, ...enfants) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === "text") e.textContent = sansTiret(v);
      else if (k === "on") for (const ev in v) e.addEventListener(ev, v[ev]);
      else if (k === "style") e.style.cssText = v; // CSSOM : passe sous une CSP stricte
      else e.setAttribute(k, v === true ? "" : k === "title" || k === "aria-label" ? sansTiret(v) : v);
    }
    for (const c of enfants.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(sansTiret(c)));
    return e;
  }
  const NS = "http://www.w3.org/2000/svg";
  function icone(d) {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    for (const p of [].concat(d)) {
      const c = document.createElementNS(NS, "path");
      c.setAttribute("d", p);
      s.append(c);
    }
    return s;
  }
  const ICONES = window.QG_ICONES;

  // raison d'un bloc absent : bloc planté, bloc qui dit lui-même ce qui manque, ou bloc pas encore produit
  function absent(d, cle) {
    const err = d && d.blocs_erreurs;
    if (err) {
      const e = Array.isArray(err) ? err.find((x) => x === cle || (x && (x.bloc === cle || x.nom === cle))) : err[cle];
      if (e) return "the report failed" + (typeof e === "object" && (e.erreur || e.message) ? " (" + String(e.erreur || e.message).slice(0, 120) + ")" : typeof e === "string" && e !== cle ? " (" + e.slice(0, 120) + ")" : "");
    }
    const v = d && d[cle];
    if (v == null) return "this report has not arrived yet";
    if (typeof v === "object" && !Array.isArray(v) && (v.absent || v.raison || v.erreur)) return String(v.absent || v.raison || v.erreur);
    return null;
  }
  const vide = (raison) => h("p", { class: "rb-note rb-absent", text: "Missing data: " + raison });

  /* une rangée de choix défile chez elle : le choix actif revient au centre, sans jamais bouger la page */
  const montrerChoisi = (barre) => requestAnimationFrame(() => {
    const b = barre.querySelector('[aria-pressed="true"], [aria-selected="true"], [aria-current]');
    if (b) barre.scrollLeft += b.getBoundingClientRect().left - barre.getBoundingClientRect().left - (barre.clientWidth - b.offsetWidth) / 2;
  });

  const outils = {
    montrerChoisi, ouvrirSkill, ouvrirPanneau, auFermerFiche: (fn) => { finFiche = fn; }, ouvrirLancement, choixLancement, kv, absent, vide, API, RELAIS, rel, nombre, compact, famille, recente, couleur, reduit, dateLongue, h, icone, ICONES, AGENTS, LIB_ETAT,
    ouvrirRoutine(r, decl) {
      ouvrirPanneau(r.nom, [
        h("p", { class: "rb-note", text: [r.freq, r.scope].filter(Boolean).join(" · ") || "No time specified" }),
        r.raison ? h("p", { text: r.raison }) : null,
      ].filter(Boolean), decl);
    },
    get filtre() { return S.filtre; },
    set filtre(f) { S.filtre = f; },
    // Navigation : qg utilise pushState pour les 5 vues principales, hash pour secondaires ; dash utilise hash.
    aller: (nom, { conversation, missions = false, ficheProjet, tache, proposition, onglet } = {}) => {
      if (nom === "agents") { nom = "carte"; missions = true; }
      const chemin = EST_QG && VUE_CHEMIN[nom] ? VUE_CHEMIN[nom] : (location.pathname + "#" + nom);
      const cible = new URL(chemin, location.origin);
      if (conversation) {
        if (EST_QG) cible.searchParams.set("conversation", conversation);
        else cible.hash += "/" + encodeURIComponent(conversation);
      }
      if (ficheProjet) cible.searchParams.set("fiche", ficheProjet);
      if (tache) cible.searchParams.set("tache", tache);
      if (onglet) cible.searchParams.set("onglet", onglet);
      if (missions) cible.hash = EST_QG ? "missions" : "carte/missions";
      pousser(nom, cible);
      monter(nom + (missions ? "/missions" : (!EST_QG && conversation ? "/" + conversation : "")), proposition);
    },
    // relit le relevé tout de suite : un soin fini y fait monter le score sans attendre les 5 minutes
    recharger: () => charger(false),
  };
  window.COCKPIT = outils;

  /* ---------------------------------------------------------------- recherche globale de l'en-tête */
  // La requête reste locale : projets, tâches et conversations se chargent en bloc, jamais par frappe.
  (function recherche() {
    const champ = document.getElementById("rb-recherche-champ");
    const boite = document.getElementById("rb-recherche-res");
    if (!champ || !boite) return;
    const MAX = 6;
    let tour = 0, attente, lues = 0, partout = false;
    // Les mêmes copies locales que le Canevas et le Chat, relues au plus une fois par minute.
    let titresFils = new Map();
    async function relireCopies() {
      if (!RELAIS || Date.now() - lues < 60000) return;
      lues = Date.now();
      const lire = async (chemin, action) => {
        const r = await fetch(RELAIS + chemin, { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      };
      const BR = window.BRIQUES;
      await Promise.allSettled([
        lire("/cap", "lire_activite").then(({ prochains_gestes, ...lu }) => { if (lu.observation && Array.isArray(lu.projets) && Array.isArray(lu.cartes)) BR.ecrire("qg.copie.activite", { t: Date.now(), lu }); }),
        lire("/parler", "chat_liste").then((lu) => {
          if (!lu.fils) return;
          titresFils = new Map(lu.fils.map(f => [String(f.id), f.titre]));
          BR.ecrire("chat.liste", { ...lu, fils: lu.fils.slice(0, 80) });
          if (boite.querySelector("[data-reprise]") && !boite.matches(":active")) reprises();
        }),
      ]);
      if (document.activeElement === champ && champ.value.trim()) chercher();
    }
    function taches() {
      const copie = window.BRIQUES.lire("qg.copie.activite");
      return Date.now() - copie.t < 600000 ? copie.lu.projets.flatMap((p) => (p.actifs || []).map((c) => ({ ...c, projet: p.nom }))) : [];
    }
    /* Le serveur cherche aussi dans le contenu des messages : une demande, une fois la frappe posée. */
    let trouves = { q: "", fils: [] }, pose = 0;
    const fils = (q) => trouves.q === q ? trouves.fils : window.BRIQUES.lire("chat.liste").fils || [];
    function fouiller(q) {
      clearTimeout(pose);
      if (RELAIS && q.length > 2 && trouves.q !== q) pose = setTimeout(async () => {
        try {
          const r = await fetch(RELAIS + "/parler", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "chat_liste", cherche: q }) });
          const lu = r.ok ? await r.json() : null;
          if (lu?.fils && champ.value.trim() === q) { trouves = { q, fils: lu.fils.map((f) => ({ ...f, trouve: q })) }; chercher(); }
        } catch (e) { /* la copie locale reste */ }
      }, 300);
    }
    const cleFiltre = "qg.filtre.chat";
    const retenirFiltre = () => {
      if (!["lanceur","conversations"].includes(S.nom)) return;
      try {
        if (champ.value.trim()) sessionStorage.setItem(cleFiltre, champ.value.slice(0, 200));
        else sessionStorage.removeItem(cleFiltre);
      } catch { /* onglet sans stockage */ }
    };
    outils.reprendreFiltre = () => {
      if (!["lanceur","conversations"].includes(S.nom)) return;
      try { champ.value = sessionStorage.getItem(cleFiltre) || ""; } catch { return; }
      if (champ.value) S.vue.filtrer?.(champ.value.trim());
    };
    let menuProjet, renduDiffere;
    const fermer = () => {
      ++tour; attente = null; renduDiffere = null;
      if (menuProjet?.open) menuProjet.close();
      boite.hidden = true; COMMUN.retirer(boite); boite.replaceChildren();
    };
    const effacer = () => {
      champ.value = "";
      retenirFiltre();
      partout = false;
      window.QG_TOILE?.filtrer?.("");
      S.vue?.filtrer?.("");
      fermer();
    };
    /* Une vue qui sait filtrer (le Chat) répond dans sa propre liste ; le reste du QG s'ouvre à la demande. */
    outils.chercherPartout = () => { partout = true; champ.focus(); chercher(); };
    outils.adapterRecherche = (nom) => {
      const dit = ["lanceur", "conversations"].includes(nom) ? "Conversations" : "Search";
      fermer();
      partout = false;
      champ.value = "";
      if (champ.placeholder === dit) return;
      champ.placeholder = dit;
      champ.setAttribute("aria-label", dit === "Search" ? "Search H3 Deck" : "Search conversations");
    };
    const ligne = (tag, attrs, ico, titre, sous) => h(tag, Object.assign({ class: "rb-cr-l" }, attrs), icone(ico),
      h("span", { class: "rb-txt" }, h("b", { text: titre }), sous ? h("small", { text: sous }) : null));
    function groupe(titre, total, lignes) {
      return [h("div", { class: "rb-cr-t" }, h("span", { text: titre }), h("span", { text: total > MAX ? MAX + " of " + total : String(total) })), lignes];
    }
    // La recherche vide sert de raccourci sans ajouter de barre au QG.
    function reprises() {
      const reprise = window.QG_REPRISE;
      if (!reprise || champ.value.trim() || champ !== document.activeElement) return;
      const choix = reprise.proposer(titresFils);
      if (!choix.length) return;
      const lignes = choix.map(r => ligne("button", { type:"button", "data-reprise":r.vue, on:{click:() => {
        fermer();
        champ.blur();
        reprise.ouvrir(r, outils);
      }}}, ICONES[window.QG_VUES[r.vue]], r.titre,
        (r.distant ? "Another device" : r.vue === "fil" ? "Chat" : r.vue === "projet" ? "Project" : "Page") + " · " + (Date.now() - r.t < 60000 ? "just now" : COMMUN.relatif(r.t / 1000))));
      boite.replaceChildren(...groupe("Resume", choix.length, lignes).flat());
      boite.hidden = false;
      COMMUN.couche(boite, () => !boite.hidden, fermer);
      calerResultats();
    }
    function chercher() {
      const q = champ.value.trim();
      window.QG_TOILE?.filtrer?.(q);
      S.vue?.filtrer?.(q);
      if (S.vue?.filtrer && !partout) return fermer();
      fouiller(q);
      if (!q) return fermer();
      const ticket = ++tour;
      const projets = RELAIS && window.QG_TOILE ? window.QG_TOILE.catalogue(RELAIS) : [];
      const afficher = (resultats, indisponible = false) => {
        if (ticket !== tour) return;
        rendre(q, resultats, indisponible);
      };
      if (Array.isArray(projets)) {
        attente = null;
        afficher(projets);
      } else {
        rendre(q, null);
        attente = projets.then(liste => afficher(liste), () => afficher([], true));
      }
    }
    function rendre(q, projets, indisponible = false) {
      if (menuProjet?.open) {
        renduDiffere = () => rendre(q, projets, indisponible);
        return;
      }
      const d = S.donnees || {};
      const cock = d.cockpit || {};
      const fin = effacer;
      const vues = [["carte", "Activity", "projects canvas agents tracking missions live"], ["lanceur", "Chat", "conversations"],
        ["sante", "Health", "diagnostic"], ["conso", "Spending", "usage quota spending costs health"], ["taches", "Tasks", "routines"], ["configuration", "Settings", "settings rooms topics harness models accounts hermes notifications preferences alerts"]];
      // Chaque groupe : son nom, ses éléments, ce qui les nomme et le reste de leur texte, puis leur ligne.
      const groupes = [
        ["Projects", projets || [], (x) => [x.titres, [x.categorie]], (projet) => {
          const resultat = ligne("button", {
            type: "button", "data-resultat-projet": projet.id, "data-k": "ouvrir:" + projet.id, on: { click: () => {
              fin();
              if (!window.QG_TOILE.ficheProjet?.(projet.id)) outils.aller("carte", { ficheProjet: projet.id });
            } },
          }, ICONES.dossier, projet.nom, projet.categorie);
          const options = h("button", {
            type: "button", class: "ui-btn icone calme", "aria-haspopup": "dialog",
            "aria-label": "Project options · " + projet.nom, "data-k": "projet:" + projet.id,
            on: { click: e => {
              const menu = window.QG_TOILE.menuAffichage(RELAIS, e.currentTarget, boite.parentElement, projet);
              menuProjet = menu;
              menu.addEventListener("close", () => {
                if (menuProjet !== menu) return;
                menuProjet = null;
                const reprendre = renduDiffere;
                renduDiffere = null;
                if (reprendre && !boite.hidden) reprendre();
              }, {once: true});
            } },
          }, icone(ICONES.menu));
          return h("div", {class: "rb-cr-projet"}, resultat, options);
        }],
        ["Active tasks", taches(), (c) => [[c.titre], [c.projet, c.agent, c.modele, ...(c.sous_agents || []).map((s) => s.titre)]], (c) => ligne("button", {
          type: "button", "data-resultat-tache": c.id, on: { click: () => {
            fin();
            if (!window.QG_TOILE.tache?.(c.id)) outils.aller("carte", { tache: c.id });
          } },
        }, ICONES.eclair, c.titre, c.projet)],
        ["Go to", vues, ([, titre, alias]) => [[titre, ...alias.split(" ")], [alias]], ([id, titre]) => ligne("button", { type: "button", on: { click: () => {
          fin();
          outils.aller(id);
          main.tabIndex = -1; main.focus({ preventScroll: true });
        } } }, ICONES.horloge, titre)],
        ["Conversations", fils(q), (c) => [[c.titre], [c.projet, c.apercu, c.trouve]], (c) => ligne("button", {
          type: "button", "data-resultat-conversation": c.id, on: { click: () => { fin(); outils.aller("lanceur", { conversation: c.id }); } },
        }, ICONES.fil, c.titre || "Untitled", c.maj ? rel(c.maj) : "")],
        ["Settings", window.VUES.configuration.trouver(d.configuration, q), (r) => [[r.nom], [r.detail, q]], (r) => ligne("button", { type: "button", on: { click: () => {
          fin(); window.VUES.configuration.chercher(r.tout || r.nom); outils.aller("configuration");
          main.tabIndex = -1; main.focus({ preventScroll: true });
        } } }, ICONES.reglage, r.nom, r.detail)],
        ["Skills", (cock.sante || {}).skills || [], (s) => [[s.n], [s.d]], (s) => ligne("button", { type: "button", on: { click: () => { fin(); ouvrirSkill(s.n, champ); } } }, ICONES.skill, s.n, s.d)],
        ["Applications", d.micro_apps || [], (a) => [[a.nom], [a.description]], (a) => window.QG_FENETRES.a(a.icone)
          ? ligne("button", { type: "button", on: { click: () => {
            fin();
            if (!window.QG_FENETRES.montee()) outils.aller("carte");
            window.QG_FENETRES.ouvrir(a.icone);
          } } }, window.QG_FENETRES.trait(a.icone), a.nom, a.description)
          : ligne("a", { href: a.url, target: "_blank", rel: "noopener", on: { click: fin } }, ICONES.applications, a.nom, a.description)],
        ["Routines", (cock.semaine || {}).lignes || [], (r) => [[r.nom], [r.scope]], (r) => ligne("button", { type: "button", on: { click: () => {
          fin(); outils.ouvrirRoutine(r, champ);
        } } }, ICONES.horloge, r.nom, [r.freq, r.scope].filter(Boolean).join(" · "))],
        ["Artifacts", d.artefacts || [], (a) => [[a.nom], [a.chemin]], (a) => ligne("div", { title: a.chemin }, ICONES.document, a.nom, a.chemin)],
      ];
      const passe = (faute) => groupes.map(([nom, liste, champs, dessiner]) => ({ nom, dessiner, trouves: COMMUN.trier(liste, q, champs, faute) }))
        .filter((g) => g.trouves.length).sort((a, b) => a.trouves[0].note - b.trouves[0].note);
      let trouves = passe(false);
      if (!trouves.length && projets) trouves = passe(true); // une faute de frappe n'est admise que si rien d'exact n'existe
      const blocs = trouves.map(({ nom, dessiner, trouves: t }) => {
        const lignes = t.slice(0, MAX).map((r) => dessiner(r.x));
        if (nom === "Settings" && t.length > MAX) lignes.push(dessiner({ nom: "See the " + t.length + " settings", tout: q }));
        return groupe(nom, t.length, lignes);
      });
      if (!projets || indisponible) blocs.unshift(h("p", { class: "rb-cr-vide", role: "status", text: indisponible ? "Projects unavailable" : "Loading projects…" }));
      COMMUN.gardeFocus(boite, () => {
        boite.replaceChildren(...(blocs.length ? blocs.flat(Infinity) : [h("p", { class: "rb-cr-vide", role: "status", text: "No results for “" + q + "”" })]));
      });
      boite.scrollTop = 0;
      boite.hidden = false; COMMUN.couche(boite, () => !boite.hidden, effacer);
      calerResultats();
    }
    const cadre = champ.closest(".rb-tete");
    const viewport = window.visualViewport;
    function calerResultats() {
      if (boite.hidden || !viewport || viewport.scale > 1.01) return;
      const place = viewport.offsetTop + viewport.height - cadre.getBoundingClientRect().bottom;
      boite.style.setProperty("--recherche-place", Math.max(0, place) + "px");
    }
    viewport?.addEventListener("resize", calerResultats);
    viewport?.addEventListener("scroll", calerResultats);
    champ.addEventListener("input", () => { retenirFiltre(); partout = false; chercher(); });
    champ.addEventListener("focus", () => {
      const copies = relireCopies();
      if (champ.value.trim()) return chercher();
      if (partout || !window.QG_REPRISE) return;
      const ticket = ++tour;
      reprises();
      const actualiser = () => { if (tour === ticket) reprises(); };
      copies.then(actualiser);
      window.QG_REPRISE.synchroniser(true).then(actualiser);
    });
    boite.addEventListener("pointerdown", () => {
      if (boite.querySelector("[data-reprise]")) ++tour;
    });
    champ.addEventListener("click", () => {
      if (boite.hidden && !partout) reprises();
    });
    champ.addEventListener("keydown", async (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter" && attente) {
        e.preventDefault();
        const ticket = tour;
        await attente;
        if (ticket !== tour || champ !== document.activeElement) return;
      }
      if (e.key === "ArrowDown" && !boite.hidden) {
        const prem = boite.querySelector("a.rb-cr-l, button.rb-cr-l");
        if (prem) { e.preventDefault(); prem.focus(); }
      } else if (e.key === "Enter") {
        e.preventDefault();
        const prem = boite.querySelector("a.rb-cr-l, button.rb-cr-l");
        if (prem) prem.click();
      } else if (e.key === "Escape") {
        e.stopPropagation();
        effacer();
        champ.focus();
      }
    });
    boite.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault(); effacer(); champ.focus();
    });
    document.addEventListener("pointerdown", (e) => { if (!boite.hidden && !e.target.closest("#rb-recherche")) fermer(); });
    window.addEventListener("hashchange", fermer);
  })();

  /* ---------------------------------------------------------------- fiche d'une skill */

  const fiche = document.getElementById("rb-fiche");
  const ficheCorps = document.getElementById("rb-fiche-corps");
  const perso = document.getElementById("rb-perso"), persoPanneau = document.getElementById("rb-perso-panneau");
  const menu = document.getElementById("rb-menu"), menuPanneau = document.getElementById("rb-menu-panneau");
  /* au téléphone, « Personnaliser » est rangé dans le menu : c'est lui qui reste à l'écran */
  const ancrePerso = () => (menuPanneau.contains(perso) ? menu : perso);
  persoPanneau.addEventListener("beforetoggle", (e) => {
    if (e.newState !== "open") return;
    if (!perso.onclick || !persoPanneau.firstChild) { e.preventDefault(); return; }
    persoPanneau.style.setProperty("--perso-haut", ancrePerso().getBoundingClientRect().bottom + "px");
  });
  persoPanneau.addEventListener("toggle", () => {
    const ouvert = persoPanneau.matches(":popover-open");
    perso.setAttribute("aria-expanded", String(ouvert));
    /* le menu reste ouvert dessous, hors d'atteinte ; il reprend le focus à la fermeture */
    menuPanneau.inert = ouvert;
    if (!menuPanneau.matches(":popover-open")) return;
    if (ouvert) persoPanneau.focus();
    else if (document.activeElement !== menu) perso.focus();
  });
  menuPanneau.addEventListener("toggle", () => {
    menu.setAttribute("aria-expanded", String(menuPanneau.matches(":popover-open")));
  });
  let declencheur = null;
  let fondInerte = [], finFiche = null;

  function montrerFiche() {
    if (persoPanneau.contains(declencheur)) declencheur = ancrePerso();
    persoPanneau.hidePopover(); menuPanneau.hidePopover();
    if (fiche.hidden) {
      fondInerte = [...document.body.children].filter((e) => e !== fiche && !e.inert && !["SCRIPT", "STYLE"].includes(e.tagName));
      fondInerte.forEach((e) => { e.inert = true; });
    }
    fiche.hidden = false; COMMUN.couche(fiche, () => !fiche.hidden, fermerFiche);
    document.body.classList.add("rb-bloque");
    const boite = fiche.querySelector(".rb-fiche-boite");
    boite.focus({ preventScroll: true });
    boite.scrollTop = 0;
  }

  function fermerFiche() {
    if (fiche.hidden) return;
    fiche.hidden = true; COMMUN.retirer(fiche);
    finFiche?.(); finFiche = null;
    fondInerte.forEach((e) => { e.inert = false; });
    fondInerte = [];
    document.body.classList.remove("rb-bloque");
    if (declencheur && declencheur.focus) declencheur.focus({ preventScroll: true });
  }
  fiche.addEventListener("click", (e) => { if (e.target.closest("[data-fermer]")) fermerFiche(); });
  // Échap ferme d'abord le menu ouvert, pas la fiche qui le contient.
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && e.target.matches?.("select option")) e.stopPropagation(); }, true);
  document.addEventListener("keydown", (e) => {
    if (fiche.hidden) return;
    if (e.key === "Escape") { e.preventDefault(); fermerFiche(); }
    if (e.key !== "Tab") return;
    const controles = [...fiche.querySelectorAll('button, a[href], input, select, textarea, summary, [tabindex]')]
      .filter((el) => !el.matches(":disabled") && el.tabIndex >= 0 && el.getClientRects().length && getComputedStyle(el).visibility === "visible");
    const debut = controles[0], fin = controles.at(-1);
    if (e.shiftKey ? !controles.includes(document.activeElement) || document.activeElement === debut : document.activeElement === fin) {
      e.preventDefault(); (e.shiftKey ? fin : debut)?.focus();
    }
  });

  function blocDiff(d) {
    if (!d || !d.lignes) return h("p", { class: "rb-note", text: "No diff in the snapshot." });
    const pre = h("pre", { class: "rb-diff" });
    for (const l of d.lignes) {
      const c = l.startsWith("+") && !l.startsWith("+++") ? "plus" : l.startsWith("-") && !l.startsWith("---") ? "moins" : l.startsWith("@@") ? "zone" : "";
      pre.append(h("span", { class: c, text: l + "\n" }));
    }
    const sortie = [pre];
    if (d.tronque) sortie.push(h("p", { class: "rb-note", text: "Diff limited to 150 lines." }));
    return sortie;
  }

  function dernierChangement(nom) {
    const evts = (S.donnees.cockpit.vie && S.donnees.cockpit.vie.evenements) || [];
    const liste = evts.filter((e) => e.voie === "skills" && e.titre === nom).sort((a, b) => b.t - a.t);
    const adoptee = ((S.donnees.cockpit.boucle || {}).adoptees || []).find((a) => a.skill === nom);
    const avecDiff = liste.find((e) => e.diff && e.diff.k);
    if (avecDiff) return { evt: avecDiff, diff: S.donnees.diffs && S.donnees.diffs[avecDiff.diff.k] };
    if (adoptee && adoptee.sha) {
      const cle = Object.keys(S.donnees.diffs || {}).find((k) => k.endsWith("|" + adoptee.sha));
      if (cle) return { evt: liste[0], diff: S.donnees.diffs[cle], adoptee };
    }
    return { evt: liste[0], diff: null };
  }

  // le même cadre que la fiche, pour tout autre contenu (recos, artefacts, lancement)
  function ouvrirPanneau(titre, corps, decl) {
    if (decl === perso) {
      if (!persoPanneau.matches(":popover-open")) {
        persoPanneau.replaceChildren(h("h2", { id: "rb-perso-titre", text: titre }), ...[].concat(corps));
      }
      return persoPanneau;
    }
    if (fiche.hidden || (decl && !fiche.contains(decl))) declencheur = decl || document.activeElement;
    finFiche?.(); finFiche = null;
    ficheCorps.replaceChildren(h("h2", { id: "rb-fiche-titre", class: "rb-fiche-nom", text: titre }), ...[].concat(corps));
    montrerFiche();
    return ficheCorps;
  }

  /* ---------------------------------------------------------------- lancer une skill */

  // choix modèle et effort retenu par skill, le temps de la page
  const CHOIX = new Map();
  function choixLancement(l) {
    if (!CHOIX.has(l.id)) {
      const m = l.modeles || [], e = l.efforts || [];
      CHOIX.set(l.id, { modele: "global", effort: null });
    }
    return CHOIX.get(l.id);
  }

  // étape "choix" : la grille modèle et effort ; étape "confirmer" : le résumé puis le POST
  function ouvrirLancement(l, decl, etape, quandChoix) {
    if (!l.cataloguePartage && !l.interdit) {
      const statut = h('p', { class: 'rb-note', role: 'status', text: "Loading models…" });
      ouvrirPanneau(l.titre || l.nom || "Start", [statut], decl);
      fetch(RELAIS + '/parler', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'modeles_actions' }), cache: 'no-store' })
        .then(r => r.json().then(j => { if (!r.ok) throw new Error(j.erreur || "Catalog unavailable"); return j; }))
        .then(j => ouvrirLancement(Object.assign({}, l, { cataloguePartage: j,
          modeles: ['global', ...j.modeles.map(m => m.id)], efforts: [] }), decl, etape, quandChoix))
        .catch(() => { statut.textContent = "Catalog unavailable. No fallback model is set."; });
      return;
    }
    const c = choixLancement(l);
    const titre = l.titre || "/" + l.nom;
    if (l.interdit) {
      ouvrirPanneau(titre, [h("p", { class: "rb-note ko", text: "Launch blocked: " + (l.raison || "skill blocked by server policy") + "." }),
        h("p", { class: "rb-note", text: "The server blocks skills that send messages or change accounts from running here." })], decl);
      return;
    }
    if (etape !== "confirmer" && !l.cataloguePartage) {
      const grille = h("div", { class: "rb-mx", role: "radiogroup", "aria-label": "Model and effort" });
      const efforts = l.efforts || [];
      const dessine = () => {
        grille.replaceChildren(
          h("div", { class: "rb-mx-l rb-mx-tete" }, h("span"), h("div", { class: "rb-mx-piste", style: "--n:" + efforts.length }, efforts.map((e) => h("span", { text: e })))),
          ...(l.modeles || []).map((m) => {
            const ici = m === c.modele, idx = efforts.indexOf(c.effort);
            return h("div", { class: "rb-mx-l" + (ici ? " on" : "") },
              h("span", { class: "rb-mx-nom mod-" + m, text: m }),
              h("div", { class: "rb-mx-piste", style: "--n:" + efforts.length + (ici && idx >= 0 ? ";--i:" + idx : "") },
                ici && idx >= 0 ? h("i", { class: "rb-mx-barre" }) : null,
                efforts.map((e) => h("button", { type: "button", role: "radio", "aria-checked": ici && e === c.effort ? "true" : "false",
                  "aria-label": m + " · " + e, title: m + " · " + e,
                  on: { click: () => { c.modele = m; c.effort = e; dessine(); if (quandChoix) quandChoix(c); } } }))));
          }));
      };
      dessine();
      ouvrirPanneau(titre + ": model and effort", [grille,
        h("button", { type: "button", class: "rb-lancer ui-btn fort", text: "Start", on: { click: (e) => ouvrirLancement(l, decl, "confirmer", quandChoix) } })], decl);
      return;
    }
    const etat = h("p", { class: "rb-note", "aria-live": "polite" });
    const ok = h("button", { type: "button", class: "rb-lancer ui-btn fort", text: "Confirm launch" });
    ok.addEventListener("click", () => {
      if (!RELAIS) { etat.className = "rb-note ko"; etat.textContent = "Starting this requires a live API."; return; }
      ok.disabled = true;
      etat.textContent = "Sending to server…";
      fetch(RELAIS + (l.chemin || "/lancer"), { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(l.corps ? l.corps(c) : { skill: l.id, modele: c.modele, effort: c.effort }) })
        .then((r) => r.json().catch(() => ({})).then((j) => ({ r, j })))
        .then(({ r, j }) => {
          if (r.ok && j.ok !== false) {
            etat.className = "rb-note rb-ok";
            etat.textContent = "Started" + (j.id ? " : " + j.id : "") + ". The report will appear in H3 Deck."; if (l.apres) l.apres(j);
            return;
          }
          ok.disabled = false;
          etat.className = "rb-note ko";
          etat.textContent = r.status === 401 ? "Session expired. Sign in to the dashboard again."
            : r.status === 404 || r.status === 501 ? "Starting from this page requires a live API."
            : "Rejected: " + (j.erreur || j.message || "HTTP " + r.status);
        })
        .catch((e) => { ok.disabled = false; etat.className = "rb-note ko"; etat.textContent = "Could not reach the server: " + e.message; });
    });
    // modèle et effort se changent ici, sur la même fenêtre : une rangée de puces par réglage
    const reglage = (nom, valeurs, cle) => {
      const rang = h("div", { class: "rb-reg-p", role: "radiogroup", "aria-label": nom });
      const dessine = () => rang.replaceChildren(...valeurs.map((v) => h("button", { type: "button", role: "radio",
        class: "rb-puce" + (v === c[cle] ? " on" + (cle === "modele" ? " mod-" + v : "") : ""), "aria-checked": v === c[cle] ? "true" : "false", text: v,
        on: { click: () => { c[cle] = v; dessine(); if (quandChoix) quandChoix(c); } } })));
      dessine();
      return h("div", { class: "rb-reg" }, h("span", { class: "rb-reg-n", text: nom }), rang);
    };
    ouvrirPanneau(l.question || "Start " + titre + "?", [
      kv([...(l.lignes || []), ["Agent", l.agent ? AGENTS[l.agent] || l.agent : null], ["Where", "Background agent, report in H3 Deck"]]),
      l.cataloguePartage ? selecteurModele(l, c) : reglage("Model", l.modeles || [], "modele"),
      l.cataloguePartage ? null : reglage("Effort", l.efforts || [], "effort"),
      h("div", { class: "rb-lancer-l rb-lancer-un" }, ok),
      etat], decl);
  }

  function selecteurModele(l, c) {
    const j = l.cataloguePartage;
    const recherche = h('input', { type: 'search', placeholder: "Search models", 'aria-label': "Search models" });
    const select = h('select', { 'aria-label': "Model", style: 'width:100%;min-height:44px' });
    const dessine = () => {
      const q = recherche.value.toLowerCase();
      const rows = j.modeles.filter(m => m.id === c.modele || (m.nom + ' ' + m.id).toLowerCase().includes(q));
      select.replaceChildren(h('option', { value: 'global', text: 'Global: ' + j.defaut }),
        ...rows.map(m => h('option', { value: m.id, text: m.fournisseur + ' / ' + m.nom + (m.etat === 'epuise' ? " (quota reached)" : ''), disabled: m.etat === 'epuise' })));
      if ([...select.options].some(o => o.value === c.modele && !o.disabled)) select.value = c.modele;
      else if (c.modele !== select.value) { c.modele = select.value; c.effort = null; }
    };
    recherche.addEventListener('input', dessine);
    select.addEventListener('change', () => { c.modele = select.value; c.effort = null; });
    dessine();
    return h('div', { class: 'rb-reg' }, recherche, select);
  }

  function kv(lignes) {
    return h("dl", { class: "rb-kv" }, lignes.filter((l) => l[1] != null && l[1] !== "").map(([k, v]) => h("div", {}, h("dt", { text: k }), h("dd", { text: String(v) }))));
  }

  function ouvrirSkill(nom, decl) {
    const s = (S.donnees.cockpit.sante.skills || []).find((x) => x.n === nom);
    if (!s) return;
    declencheur = decl || document.activeElement;
    const p = s.p, rt = s.r;
    const ch = dernierChangement(nom);
    const agents = [...s.ag].map((c) => AGENTS[c] || c);
    const corps = [
      h("h2", { id: "rb-fiche-titre", class: "rb-fiche-nom", text: "/" + s.n }),
      h("div", { class: "rb-fiche-tete" },
        h("span", { class: "rb-pt " + s.e }),
        h("span", { class: "rb-fiche-etat " + s.e, text: LIB_ETAT[s.e] + (s.e !== "off" ? " · score " + s.sc : "") }),
        recente(s) ? h("span", { class: "rb-fiche-recente", text: "edited this week" }) : null),
      h("div", { class: "rb-fiche-ags" }, agents.map((a, i) => h("span", { class: "rb-ag ag-" + [...s.ag][i], text: a })), h("span", { class: "rb-ag", text: famille(s) })),
      kv([
        ["Updated", s.q ? rel(s.q) + " · " + dateLongue(s.q) : "unknown date"],
        ["Created", s.nais ? rel(s.nais) : null],
        ["Usage 30 j", s.u ? nombre(s.u) + (s.u > 1 ? " chargements, " : " chargement, ") + nombre(s.s) + (s.s > 1 ? " sessions" : " session") : "never loaded"],
        ["Corrected by VJ", p ? p[1] + " of " + p[0] + " sessions (" + p[2] + " %)" : "no data"],
        ["Tool failures", s.f != null ? String(s.f).replace(".", ",") + " per session" : "no data"],
        ["Mistakes", rt ? rt[0] - rt[1] + " of " + rt[0] + " (" + rt[2] + " %)" : "not measured"],
        ["Tokens 7 j", s.tk ? compact(s.tk) : "not measured"],
        ["Size", nombre(s.ln) + " lines" + (s.an ? " · " + s.an + (s.an > 1 ? " attachments changed" : " attachment changed") + " in 30 days" : "")],
        ["Copies", s.dv ? "different across agents" : s.dbl ? "duplicate in Claude and Hermes" : null],
      ]),
    ];
    if (s.ch && s.ch.length) {
      corps.push(h("div", { class: "rb-mini", text: "How this score is calculated" }),
        h("ul", { class: "rb-causes" }, s.ch.map(([e, t]) => h("li", {}, h("span", { class: "rb-pt " + e }), t))));
    }
    if (s.fm && s.fm.length) {
      corps.push(h("div", { class: "rb-mini", text: "Formatting issues" }), h("ul", { class: "rb-causes" }, s.fm.map((t) => h("li", { text: t }))));
    }
    if (s.j && s.j.some(Boolean)) {
      const max = Math.max(...s.j);
      corps.push(h("div", { class: "rb-mini", text: "Log, last 30 days" }),
        h("div", { class: "rb-barres" }, s.j.map((n) => h("i", { style: "height:" + (n ? 15 + (85 * n) / max : 4) + "%", class: n ? "on" : "", title: String(n) }))));
    }
    corps.push(h("div", { class: "rb-mini", text: "Last change" }));
    if (ch.evt) corps.push(h("p", { class: "rb-note", text: ch.evt.sous + " · " + rel(ch.evt.t) }));
    if (ch.diff) corps.push(...blocDiff(ch.diff));
    else corps.push(h("p", { class: "rb-note", text: "Only the file date is known (daily snapshots since " + ((S.donnees.cockpit.vie.photo || {}).premiere || "?") + ")." }));
    if (s.d) corps.push(h("div", { class: "rb-mini", text: "Description" }), h("p", { class: "rb-desc", text: s.d }));
    ficheCorps.replaceChildren(...corps);
    montrerFiche();
  }

  /* ---------------------------------------------------------------- démarrage */

  const main = document.getElementById("rb-vue");
  const onglets = [...document.querySelectorAll(".rb-tete [data-vue]")];
  /* Ordre de la barre et squelettes : script de tête d'index.html, déjà passé avant le premier rendu. */
  const BUREAU = matchMedia("(min-width:1100px)");
  /* Les comptes de l'espace partagé, au bout du menu : un appui ouvre la page de l'invité telle qu'il la voit. */
  fetch("/api/espace/moi", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: "{}" })
    .then((r) => (r.ok ? r.json() : {})).then(({ membres = [] }) => {
      for (const m of membres) {
        const a = document.getElementById("modele-compte").content.firstElementChild.cloneNode(true);
        a.href = "/espace?comme=" + m.id; a.lastElementChild.textContent = m.nom; a.title = "View workspace as " + m.nom;
        a.addEventListener("click", () => { try { sessionStorage.setItem("qg.avant", location.pathname + location.search); } catch (e) { /* stockage refusé : retour à l'accueil */ } });
        document.getElementById("rb-onglets").append(a);
      }
      if (membres.length) window.QG_NAV();
    }).catch(() => { /* hors ligne ou servi sans le tableau de bord : pas de bascule */ });
  // Même protection pour live.js et pour un changement de largeur.
  window.QG_ATTENTE = () => {
    if (document.querySelector("dialog.jeu[open], dialog.cap-objectif[open]")) return "when the window closes";
    return window.VUES.lanceur?.attente?.();
  };
  BUREAU.addEventListener("change", () => {
    window.QG_NAV();
    /* les vues choisissent leur structure au montage ; jamais de rechargement sur le Chat ni sur un texte en cours */
    const texte = [...document.querySelectorAll("textarea, input[type=text]")].some((x) => x.value.trim());
    if (!texte && !document.body.classList.contains("chat-plein") && !document.querySelector(".trajet .tel") && !window.QG_ATTENTE()) location.reload();
  });
  const TITRES = { conso: "Spending", sante: "Health", carte: "Activity", taches: "Tasks", lanceur: "Chat", conversations: "Chat",
    configuration: "Settings", skills: "Skills" };
  // Mapping chemins propres  -> identifiants internes (data-vue).
  // Utilise uniquement sur hote qg. ; dash garde hashchange.
  const CHEMIN_VUE = {
    "/chat": "lanceur",
    "/qg": "lanceur",
    "/agents": "carte",
    "/activite": "carte",
    "/ensemble": "carte", /* page retirée : ses favoris mènent à Activité */
    "/usage": "conso",
    "/hermes": "configuration",
    "/sante": "sante",
    "/qg/conversations": "conversations",
    "/taches": "taches",
  };
  // Mapping inverse : identifiant interne -> chemin propre (pour pushState).
  const VUE_CHEMIN = Object.fromEntries(Object.entries(CHEMIN_VUE).reverse().map(([k, v]) => [v, k]));
  VUE_CHEMIN.configuration = "/hermes?vue=configuration";
  VUE_CHEMIN["lanceur"] = "/chat";
  VUE_CHEMIN["carte"] = "/activite";
  const EST_QG = location.hostname.startsWith("qg.");
  /* Sur qg. le lien « retour » mène à / puis /chat : il ne sert à rien, VJ 13/11. */
  if (EST_QG || window.QG_HERMES) { const rr = document.querySelector(".rb-retour"); if (rr) rr.remove(); }

  /* bande des deux postes de dépense (abonnement / OpenRouter) : sur les écrans qui affichent un coût */
  const ECRANS_COUT = [];
  function monterPostes(nom) {
    const zone = document.getElementById("po-bande");
    if (!zone) return;
    zone.replaceChildren();
    zone.hidden = !(ECRANS_COUT.includes(nom) && S.donnees && window.POSTE);
    if (!zone.hidden) zone.append(window.POSTE.bande(S.donnees, outils));
  }

  /* Sans relevé : la forme de la page, ou l'erreur et de quoi réessayer. */
  function attendre() {
    main.setAttribute("aria-busy", String(!S.erreur));
    main.replaceChildren(!S.erreur ? window.QG_SQUELETTE(S.nom || document.body.dataset.vue) : h("div", { class: "sq-erreur", role: "alert" },
      h("p", { text: "Data unavailable: " + S.erreur }),
      h("button", { type: "button", class: "ui-btn fort", text: "Retry", on: { click: () => { S.erreur = ""; attendre(); main.tabIndex = -1; main.focus({ preventScroll: true }); charger(true); } } })));
  }

  /* Santé, Configuration et Tâches s'ouvrent par-dessus une des trois pages : l'historique compte combien il faut en refermer pour y revenir. */
  const ANNEXES = ["taches", "configuration", "sante"];
  function pousser(nom, cible) {
    const n = !ANNEXES.includes(nom) ? 0 : !ANNEXES.includes(S.nom) ? 1 : history.state?.annexe ? history.state.annexe + 1 : 0;
    COMMUN.pousser(n ? { annexe: n } : { interne: 1 }, cible);
  }
  function fermerAnnexe() {
    if (history.state?.annexe) return COMMUN.revenir(history.state.annexe);
    history.replaceState(null, "", EST_QG ? "/activite" : "#carte"); // ouverte par un lien direct : rien dessous
    monter("carte");
  }

  const SANS_RELEVE = ["lanceur", "conversations", "taches", "conso"];
  const autonome = (vue) => SANS_RELEVE.includes(vue) || vue === "carte" || vue === "carte/suivi" || vue === "agents";
  function monter(nom, proposition) {
    /* `#carte/agenda` : la Map sur sa vue Agenda. L'ancienne adresse `#routines` (liens, recherche, menu) y mène aussi. */
    let sous = null;
    if (nom === "hermes") nom = "configuration";
    if (nom.includes("/")) [nom, sous] = nom.split("/");
    // Les anciens favoris du graphe ouvrent désormais le canevas.
    if (["accueil", "orbes", "bulles", "applications"].includes(nom) || (EST_QG && location.pathname === "/ensemble")) {
      nom = "carte";
      sous = null;
      history.replaceState(history.state, "", EST_QG ? "/activite" : "#carte");
    }
    if (nom === "savoir" || (nom === "carte" && sous === "savoir")) {
      nom = "carte";
      sous = "missions";
      history.replaceState(history.state, "", EST_QG ? "/activite" + location.search : "#carte");
    }
    const params = new URLSearchParams(location.search);
    if (nom === "carte" && location.pathname === "/activite" && params.get("onglet") === "temps" && !params.has("voir")) {
      history.replaceState(history.state, "", "/usage?onglet=temps");
      nom = "conso";
      sous = null;
    }
    let conversation = params.get("conversation") ?? sous;
    if (window.QG_HERMES && conversation?.startsWith("projet%3A")) {
      try { conversation = decodeURIComponent(conversation); } catch { conversation = null; }
    }
    /* depuis le 2026-10-31 les routines vivent dans Usage (bloc « Routines ») : l'ancien Agenda de la Map y renvoie */
    if (nom === "routines" || nom === "frise" || (nom === "carte" && sous === "agenda")) { nom = "conso"; sous = null; try { history.replaceState(null, "", "#conso"); } catch (e) { /* adresse non modifiable */ } }
    fermerFiche();
    persoPanneau.hidePopover(); menuPanneau.hidePopover();
    /* l'onglet Agents est retiré : ses anciennes adresses mènent au canevas */
    if (nom === "agents" || (nom === "carte" && sous === "suivi")) { nom = "carte"; sous = "missions"; }
    if (!ORDRE.includes(nom) && nom !== "conversations" && !ANNEXES.includes(nom)) nom = "sante";
    window.QG_REPRISE?.quitter();
    if (S.vue && S.vue.demonter) {
      try { S.vue.demonter(); } catch (e) { console.error(e); }
    }
    S.vue = null;
    const change = nom !== S.nom;
    if (change) window.scrollTo(0, 0); /* une page neuve s'ouvre en haut, pas au défilement de la précédente */
    S.nom = nom;
    const allume = nom === "conversations" ? "lanceur" : nom;
    onglets.forEach((b) => (b.dataset.vue === allume ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
    document.body.dataset.vue = nom;
    outils.adapterRecherche?.(nom);
    monterPostes(nom);
    main.replaceChildren();
    if (!S.donnees && !autonome(sous ? nom + "/" + sous : nom)) { attendre(); return; }
    main.removeAttribute("aria-busy");
    const v = window.VUES[nom];
    if (!v) {
      main.append(h("p", { class: "rb-note", text: "“" + nom + "” is not available yet." }));
      return;
    }
    if (TITRES[nom]) main.append(h("h1", { class: "ui-lu", text: TITRES[nom] }));
    const conteneur = h("section", { class: "rb-ecran ecran-" + nom });
    main.append(conteneur);
    try {
      v.monter(conteneur, S.donnees, outils, {
        conversation: (nom === "lanceur" || nom === "conversations") && (/^[A-Za-z0-9_:-]{1,120}$/.test(conversation || "") || (window.QG_HERMES && /^projet:(?:[A-Za-z0-9_.!~*()'-]|%[0-9A-Fa-f]{2}){1,4096}$/.test(conversation || ""))) ? conversation : null,
        proposition: nom === "lanceur" ? proposition : null,
      });
      S.vue = v;
      outils.reprendreFiltre?.();
      window.QG_REPRISE?.monter(main);
      if (S.erreur && !S.donnees) v.indisponible?.(() => charger(false));
      window.ATTENTION?.poser(S.donnees, outils);
    } catch (e) {
      console.error(e);
      conteneur.append(h("p", { class: "rb-note ko", text: "This view failed: " + e.message }));
    }
  }

  onglets.forEach((b) => b.addEventListener("click", () => {
    const vue = b.dataset.vue;
    if (b.hasAttribute("aria-current") && ANNEXES.includes(vue)) fermerAnnexe();
    else if (vue === S.nom && document.body.dataset.chat === "fil" && !matchMedia("(min-width:1100px)").matches) S.vue.retour();
    else if (vue === "carte" && vue === S.nom) {
      window.QG_TOILE?.ouvrir?.();
    }
    else if (vue === S.nom) window.scrollTo({ top: 0, behavior: reduit() ? "auto" : "smooth" });
    else { pousser(vue, EST_QG ? VUE_CHEMIN[vue] : "#" + vue); monter(vue); }
  }));
  // qg : navigation pushState/popstate pour les 5 vues principales ; hashchange conserve pour vues secondaires.
  // dash : hashchange pour tout.
  if (EST_QG) {
    const suivre = () => {
      if (S.nom === "lanceur" && S.vue && location.pathname === "/chat") S.vue.naviguer(new URLSearchParams(location.search).get("conversation"));
      else monter(vueDepart());
    };
    window.addEventListener("popstate", suivre);
    /* Notification touchée : l'appli QG (android/) y va sans recharger la page. Faux : à elle de charger l'adresse. */
    window.QG_ALLER = (adresse) => {
      const u = new URL(adresse, location.origin), nom = CHEMIN_VUE[u.pathname];
      if (!nom || u.origin !== location.origin || history.state?.dialogue) return false;   // dialogue ouvert : revenir en arrière le fermerait
      window.QG_VISE = true;   // live.js (dashboard) : pas de rechargement sous ses yeux
      pousser(nom, u);
      suivre();
      return true;
    };
    // Vues secondaires (skills, tâches) restent en hash sur qg.
    window.addEventListener("hashchange", () => {
      const hash = location.hash.slice(1);
      if (hash === "agents" || hash === "carte/suivi") monter("carte/suivi");
      else if (location.pathname === "/activite" && ["suivi", "missions"].includes(hash)) monter("carte/" + hash);
      else if (hash && hash !== "suivi" && (!CHEMIN_VUE["/" + hash] || hash === "taches")) monter(hash);
    });
  } else {
    window.addEventListener("hashchange", () => monter(location.hash.slice(1)));
  }

  /* ---------------------------------------------------------------- chargement */

  function synchro() {
    const el = document.getElementById("rb-synchro");
    const env = S.env || {};
    el.className = "rb-synchro " + (env.etat === "ok" || !env.etat ? "" : "ko");
    const age = env.age != null ? env.age : Math.round(Date.now() / 1000 - (S.donnees.genere || 0));
    const lib = env.etat === "vieux" ? "outdated report · " : "";
    const txt = lib + "reported " + (age < 90 ? "just now" : "il y a " + (age < 3600 ? Math.round(age / 60) + " min" : Math.round(age / 3600) + " h"));
    el.title = txt; el.setAttribute("aria-label", txt);
  }

  /* Vue demandée par l'adresse. Conversion de l'ancien /stack#... en route propre. */
  function vueDepart() {
    if (!EST_QG) return location.hash.slice(1) || "sante";
    const chemin = location.pathname;
    const hash = location.hash;
    if (chemin === "/agents" || hash === "#agents" || hash === "#carte/suivi") return "carte/suivi";
    if (hash === "#savoir" || hash === "#carte/savoir") return "carte/savoir";
    if (hash === "#skills") return "skills";
    if (chemin === "/activite" && (hash === "#suivi" || hash === "#missions")) return "carte/" + hash.slice(1);
    if (chemin === "/stack" && location.hash) {
      const ancien = location.hash.slice(1);
      const MAP_ANCIEN = {"lanceur": "/chat", "conversations": "/chat", "agents": "/activite#missions", "carte": "/activite", "conso": "/usage", "accueil": "/activite", "sante": "/sante"};
      const nouveau = MAP_ANCIEN[ancien] || "/chat";
      try { history.replaceState(null, "", nouveau); } catch (e) {}
      return nouveau === "/activite#missions" ? "carte/missions" : CHEMIN_VUE[nouveau] || "sante";
    }
    return CHEMIN_VUE[chemin] || "sante";
  }

  let repriseReseau, echecs = 0;
  function indisponible(raison, expire = false) {
    const sy = document.getElementById("rb-synchro");
    sy.className = "rb-synchro ko";
    sy.title = raison;
    sy.setAttribute("aria-label", raison);
    sy.textContent = expire ? "Session expired" : navigator.onLine ? "Refresh needed" : "Offline";
    clearTimeout(repriseReseau);
    if (!expire && !document.hidden && navigator.onLine) {
      repriseReseau = setTimeout(() => charger(false), Math.min(60000, 2000 * 2 ** echecs++));
    }
  }
  window.addEventListener("offline", () => indisponible("Offline. Information may be out of date."));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && echecs && navigator.onLine) charger(false);
  });
  function charger(premier) {
    const avance = window.QG_RELEVE;
    window.QG_RELEVE = null;
    return (avance || window.QG_LIRE())
      .then((r) => {
        if (r.status === 401) throw new Error("session expired: sign in to the dashboard again");
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then((j) => {
        const env = j && j.donnees !== undefined ? j : { etat: "ok", donnees: j };
        if (!env.donnees || !env.donnees.cockpit) throw new Error(env.etat === "absent" ? "no report available" : "unreadable report");
        const neuf = !S.donnees || env.donnees.genere !== S.donnees.genere;
        S.env = env;
        S.donnees = env.donnees;
        S.erreur = "";
        clearTimeout(repriseReseau);
        echecs = 0;
        document.getElementById("rb-synchro").textContent = "";
        synchro();
        if (window.SANTE && window.SANTE.bouton(S.donnees)) {
          window.QG_VISAGE();
          const b = document.querySelector('.rb-tete [data-vue="sante"]');
          const lire = (n) => [n.localName, [...n.attributes].map((a) => [a.name, a.value]), [...n.children].map(lire)];
          try { localStorage.setItem("qg.sante.visage", JSON.stringify({ niv: b.dataset.niv, calme: S.donnees.sante.score === 100, svg: lire(b.querySelector("svg")) })); } catch (e) { /* stockage fermé */ }
        }
        // Determination de la vue initiale.
        // qg : chemin propre (ex /qg) ou conversion /stack#... -> nouvelle route.
        // dash : hashchange comme avant.
        const vueInitiale = vueDepart();
        if (neuf && ["carte", "conso"].includes(S.nom) && S.vue) {
          monterPostes(S.nom);
          S.vue.maj?.(S.donnees);
        }
        if (premier && S.vue && autonome(vueInitiale) && (vueInitiale === S.nom || (vueInitiale === "carte/suivi" && S.nom === "carte"))) { /* déjà monté */ }
        else if (premier || (neuf && !S.vue) || (neuf && fiche.hidden && !document.hidden && !["sante", "conso", "lanceur", "conversations", "carte", "configuration"].includes(S.nom))) monter(vueInitiale);
        else if (neuf && ["sante", "configuration"].includes(S.nom) && S.vue && S.vue.maj) S.vue.maj(S.donnees);
        window.ATTENTION?.poser(S.donnees, outils);
      })
      .catch((e) => {
        if (e.message.startsWith("session expired")) indisponible(e.message, true);
        else indisponible(navigator.onLine ? "Waiting to refresh" : "Offline");
        if (S.donnees) return;
        S.erreur = e.name === "TimeoutError" ? "the server is not responding" : e instanceof TypeError ? "could not connect" : e.message;
        if (S.vue) { S.vue.indisponible?.(() => charger(false)); return; }
        attendre();
      });
  }

  /* Le chat et le suivi direct n'ont pas besoin du relevé Stack. */
  const DEPART = vueDepart();
  if (EST_QG && ANNEXES.includes(DEPART)) COMMUN.parentDirect("/activite", { annexe: 1 });
  if (autonome(DEPART)) monter(DEPART);
  charger(true);
  // Laisser passer le premier affichage. Aucune ouverture de fil ni action en arrière-plan.
  setTimeout(() => {
    if (document.hidden || !navigator.onLine || navigator.connection?.saveData) return;
    if (S.nom !== "lanceur" && S.nom !== "conversations") window.VUES.lanceur.preparer();
    if (S.nom !== "carte") Promise.resolve(window.QG_TOILE.catalogue(RELAIS)).catch(() => {});
    if (S.nom !== "conso") window.VUES.conso.preparer(RELAIS);
    if (!document.querySelector(".us-temps[aria-current]")) window.VUES.fiches?.preparer?.();
  }, 1500);
  window.addEventListener("online", () => charger(false));
  setInterval(() => { if (!document.hidden) charger(false); }, 5 * 60 * 1000);
})();
