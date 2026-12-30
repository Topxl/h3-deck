/* Activité, « En direct » : qui travaille, qui attend VJ, ce qui repart seul, ce qui est en pause ; puis les projets, repliés.
   Lecture privée par le relais du dashboard, détails par GET /api/cap. Un agent n'est dit au travail que si le serveur le prouve. */
(function () {
  "use strict";
  window.VUES = window.VUES || {};
  const API = (document.body.dataset.api || "/api") + "/cap";
  const LARGE = window.matchMedia("(min-width: 1100px)");
  const ETATS = {
    travaille: "Execution unconfirmed in this report", inconnu: "Started, activity unconfirmed", file: "Queued", ready: "Waiting for approval",
    blocked: "Stopped", triage: "Needs clarification", todo: "Waiting for the previous step", scheduled: "Set aside", review: "In review", done: "Done", archived: "Rejected or archived",
  };
  const heure = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
  /* dans son projet, une carte n'a pas à en répéter le nom */
  const sansProjet = (titre, nom) => (titre.toLowerCase().startsWith(nom.toLowerCase() + " : ") ? titre.charAt(nom.length + 3).toUpperCase() + titre.slice(nom.length + 4) : titre);
  const nomProjet = (p) => p.nom;
  const pluriel = (n, un, des) => n + " " + (n > 1 ? des : un);
  const nomAgent = (a) => (!a || a === "default" || a === "Hermès" ? "Hermes" : a === "Agent détaché" ? "Background agent" : a);
  const texteDecision = (v) => typeof v === "string" ? v.trim() : "";
  const lignesDecision = (texte) => texteDecision(texte).split(/\r?\n/).map(l => l.trim()
    .replace(/^(?:#{1,6}|>|[-*+]|\d+[.)])\s+/, "")
    .replace(/^\*\*((?:question|décision(?: à prendre)?|choix)\s*:)\*\*\s*/i, "$1 ")
    .replace(/^\*\*(.*)\*\*$/, "$1")).filter(Boolean);
  function questionDecision(c, structure) {
    const source = texteDecision(structure.question) || texteDecision(structure.texte);
    const motif = lignesDecision(c.raison);
    // Le motif est bien celui de la décision. Dans un vieux brief, ne reprendre
    // qu'une ligne explicitement marquée, pas une question prise au hasard.
    const explicite = (l) => /^(?:question|décision(?: à prendre)?|choix)\s*:\s*\S/i.test(l);
    const ligne = motif.find(explicite) || motif.find(l => /\?\s*$|^(?:(?:il faut |merci de )?(?:choisir|trancher)|faut-il)\b/i.test(l))
      || lignesDecision(c.enonce).find(explicite) || texteDecision(c.titre) || "Start?";
    const complet = (source || ligne).replace(/\s+/g, " ");
    const extrait = complet.length > 160 ? complet.slice(0, 159).replace(/\s+\S*$/, "").trimEnd() + "…" : complet;
    return { extrait, complet: source && extrait !== complet ? complet : "" };
  }
  function optionsDecision(c, structure) {
    if (Array.isArray(structure.options)) {
      const choix = structure.options.map(o => [texteDecision(o?.libelle), texteDecision(o?.consequence)]).filter(([nom, effet]) => nom && effet);
      return choix;
    }
    // Une lettre seule ne prouve rien : A./B. peut numéroter des étapes cumulatives.
    // Accepter des intitulés explicites, ou une série sous un vrai titre d'alternatives.
    for (const source of [c.raison, c.enonce]) {
      const options = new Map();
      let section = null;
      for (const brut of texteDecision(source).split(/\r?\n/)) {
        const ligne = brut.trim(), l = lignesDecision(ligne)[0] || "";
        if (/^(?:options|alternatives|choix (?:possibles|proposés))\s*:?$/i.test(l)) {
          section = new Map();
          continue;
        }
        const nommee = l.match(/^(option|choix|alternative)\s+([a-z0-9]+)\s*[:.)]\s*(\S.*)$/i);
        const lettre = section && l.match(/^([A-D])\s*[:.)]\s*(\S.*)$/i);
        if (nommee) options.set(nommee[2].toLowerCase(), [nommee[1] + " " + nommee[2], nommee[3]]);
        if (lettre || (nommee && section)) {
          const [id, libelle, effet] = lettre ? [lettre[1], lettre[1], lettre[2]] : [nommee[2], nommee[1] + " " + nommee[2], nommee[3]];
          section.set(id.toLowerCase(), [libelle, effet]);
        } else if (section?.size >= 2) return [...section.values()];
        else if (ligne) section = null;
      }
      if (section?.size >= 2) return [...section.values()];
      if (options.size >= 2) return [...options.values()];
    }
    return [];
  }
  const brouillons = new Map();   // carte -> {titre, enonce, consigne, base} : gardés tant que la page vit ; base = le texte du serveur quand VJ a commencé
  let choisie = null;

  function noeud(tag, attrs, ...enfants) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null) continue;
      if (typeof v === "function") el.addEventListener(k, v); else el.setAttribute(k, v);
    }
    for (const e of enfants) if (e != null) el.append(e);
    return el;
  }
  function icone(d) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
    svg.setAttribute("viewBox", "0 0 20 20"); svg.setAttribute("aria-hidden", "true");
    path.setAttribute("d", d); svg.append(path);
    return svg;
  }
  // « claude-opus-5-6@ami » -> « Opus 5.6 », « gpt-6.2-sol » -> « Sol 6.2 » ; le logo dit la maison, le compte se dit à part.
  const nomModele = (m) => m.replace(/^.*\//, "").replace(/[@[:].*$/, "").replace(/-toolrelay$/, "").replace(/-\d{8}$/, "").replace(/^claude-/, "").replace(/^gpt-([\d.]+)-([a-z]+)$/, "$2 $1").replace(/(\d)-(?=\d)/g, "$1.").replace(/^gpt-/, "GPT_").replace(/-/g, " ").replace("_", "-").replace(/(^|\s)[a-z]/g, (l) => l.toUpperCase());
  // Qui a lancé la tâche, puis qui travaille vraiment : Hermès peut lancer une carte que Claude Code exécute.
  const sujetChat = (c) => c.topic === "QG Chat" || c.topic === "Chat du QG";
  const nomSujet = (c) => sujetChat(c) ? "H3 Deck Chat" : c.topic;
  const lanceur = (c) => c.lance || (c.ouvrir_topic ? "Telegram" : nomSujet(c) || (c.id.startsWith("t_") ? "Hermes" : ""));
  const lancee = (c) => (lanceur(c) ? "Started " + (lanceur(c) === "Hermès" || lanceur(c) === "Hermes" ? "by Hermes" : "from " + lanceur(c)) : null);
  const ouvrier = (c) => nomAgent(c.travaille || c.agent);
  // Le logo dit qui travaille ; le nom reste au survol et au lecteur d'écran. Un profil Hermès porte le logo Hermès.
  const LOGOS = { "Claude Code": "claude", Codex: "codex", "Background agent": null };
  function logoAgent(a, modele) {
    const nom = nomAgent(a) + (modele ? " with " + nomModele(modele) : ""), logo = nomAgent(a) in LOGOS ? LOGOS[nomAgent(a)] : "hermes";
    return logo ? noeud("span", { class: "cap-logo", "data-logo": logo, role: "img", "aria-label": nom, title: nom }) : noeud("span", { class: "cap-age" }, nom);
  }
  const chevron = () => icone(window.QG_ICONES.suivant20);
  const point = (ton) => noeud("span", { class: "cap-pt", "data-ton": ton, "aria-hidden": "true" });
  function duree(ts) {
    const m = Math.max(0, Math.round((Date.now() / 1000 - ts) / 60));
    return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") + " ago" : pluriel(Math.floor(m / 1440), "day", "days") + " ago";
  }
  const depuis = (ts) => noeud("span", { "data-depuis": ts }, duree(ts));   // rafraîchi à chaque battement
  const bref = (ts) => duree(ts).replace(/ ago$/, "");
  const age = (ts) => (Number.isFinite(ts) && ts > 0 ? noeud("span", { class: "cap-age", "data-depuis": ts, "data-bref": "" }, bref(ts)) : null);
  function sousAgents(c, branches = false) {
    const n = c.sous_agents?.length;
    if (!n) return null;
    const nombre = pluriel(n, "subagent", "subagents");
    // Dans le bouton de tâche, conserver uniquement des éléments en ligne.
    return noeud(branches ? "span" : "ul", { class: "cap-sous", "aria-label": branches ? null : nombre },
      branches && n > 1 ? noeud("span", { class: "cap-nombre" }, nombre) : null,
      ...c.sous_agents.map(s => noeud(branches ? "span" : "li", { class: "cap-enfant" },
        point("travaille"), noeud("span", {}, s.titre), noeud("span", { class: "cap-age" }, s.modele ? nomModele(s.modele) + " · " : null, age(s.debut)))));
  }
  /* les adresses écrites par les agents deviennent cliquables */
  function avecLiens(texte) {
    const f = document.createDocumentFragment();
    texte.split(/(https?:\/\/[^\s<>"')]+[^\s<>"').,;:])/).forEach((t, i) => f.append(i % 2 ? noeud("a", { href: t, target: "_blank", rel: "noopener noreferrer" }, t) : t));
    return f;
  }
  const horloge = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
  const temps = (s, f = horloge) => Number.isFinite(s) && s > 0 ? noeud("time", { datetime: new Date(s * 1000).toISOString() }, f.format(s * 1000)) : null;
  const tonFin = (c) => ({ fini: "fait", echec: "bloque" })[c.etat] || "refuse";   // un échec ne prend jamais le carré vert
  const FIN = { fini: "Done", echec: "Failed", arrete: "Stopped", interrompu: "Interrupted" };
  const LIEN_TOPIC = /^https:\/\/t\.me\/c\/3852164720\/[1-9][0-9]{0,7}$/;

  let catalogueConnu, gestesRecus;
  window.VUES.cap = {
    titre: "Activity",
    monter(ecran, donnees, outils, opt) {
      const fin = new AbortController(), signal = fin.signal;
      const RELAIS = outils && outils.RELAIS;
      let arbre = null, evenement = null, empreinte = "", carte = null, occupe = null, suite = null, demande = 0;
      let confirme = null, panne = "", brut = "";   // choix à confirmer, avis à garder en tête de page, carte telle que lue
      // Un relevé de plus de dix minutes montrerait des travaux finis : mieux vaut attendre le neuf.
      const copie = window.BRIQUES.lire("qg.copie.activite");
      let vuLe = copie.t;
      const recent = () => Date.now() - vuLe < 600000;
      if (recent()) arbre = copie.lu;
      let rates = 0;
      let vu = null, dernierReleve = true, calmesOuverts = false, fermerCarte = null;
      const developpes = new Set();

      ecran.classList.add("cap-espace");
      const statut = noeud("p", { class: "cap-situation", role: "status" }, arbre ? "" : "Loading activity…");
      const volet = (ton, titre) => {
        const n = noeud("span", { class: "cap-n" }), corps = noeud("div", {});
        return { n, corps, el: noeud("section", { class: "cap-volet", "data-ton": ton, "aria-busy": "true" }, noeud("h2", {}, point(ton), titre, n), corps) };
      };
      const travaille = volet("travaille", "In progress"), attend = volet("decider", "Other decisions");
      const liste = noeud("ul", { class: "cap-arbre", "aria-label": "Activity by project" });
      const historique = noeud("button", { type: "button", class: "ui-btn", click: () => { fermerCarte = window.QG_ACTIVITE.ouvrirMissions(outils, historique); } }, "Mission map and history");
      const projets = noeud("details", { class: "cap-volet cap-repli" }, noeud("summary", { "data-cle": "projets" }, "Projects and results", chevron()),
        window.QG_ACTIVITE ? historique : null, liste);
      const fiche = noeud("dialog", { class: "cap-fiche", "aria-label": "Decision" });
      opt.tete.append(statut);
      /* ---------- modèle d'une tâche : le catalogue partagé, lu une fois ; sans lui, Lancer garde le modèle prévu ---------- */
      let modeles = catalogueConnu?.modeles || [], defaut = catalogueConnu?.actuel || null;
      const { voulus } = opt.saisie;   // carte ou idée -> choix pas encore envoyé
      const via = (fournisseur) => modeles.find((m) => m.provider === fournisseur)?.fournisseur || fournisseur;
      const servi = (c) => (c.modele ? nomModele(c.modele) + (c.fournisseur ? " via " + via(c.fournisseur) : "") : null);
      async function lireModeles() {
        try {
          const r = await fetch(RELAIS + "/modeles", { method: "POST", credentials: "same-origin", cache: "no-store", signal,
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "modeles" }) });
          const lu = (await r.json()).hermes;
          if (!r.ok || !lu?.modeles?.length) return;
          if (signal.aborted) return;
          catalogueConnu = lu; modeles = lu.modeles; defaut = lu.actuel;
        } catch (e) { return; }
        if (signal.aborted) return;
        if (carte) actions();
        if (evenement && !fiche.querySelector(".cap-non-confirme")) dessinerEvenement();
        boucle.dessiner();
      }
      function choixModele(id, prevu) {
        if (!modeles.length) return null;
        const option = (m) => noeud("option", { value: m.id, disabled: m.etat === "epuise" ? "" : null }, nomModele(m.model) + (m.etat === "epuise" ? " (quota reached)" : ""));
        const comptes = [...new Set(modeles.map((m) => m.fournisseur))];
        const liste = noeud("select", { id: "modele-" + id, change: () => { voulus.set(id, liste.value); montrer(); } },
          noeud("option", { value: "" }, "Default" + (defaut?.model ? " · " + nomModele(defaut.model) : "")),
          prevu && !modeles.some((m) => m.id === prevu) ? noeud("option", { value: prevu }, nomModele(prevu.replace(/^[^:]*:/, ""))) : null,
          ...comptes.map((f) => noeud("optgroup", { label: f }, ...modeles.filter((m) => m.fournisseur === f).map(option))));
        liste.value = voulus.get(id) ?? prevu;
        // Un écrou discret : la liste, invisible, est posée dessus. Il s'allume quand VJ a changé le modèle prévu.
        const ecrou = icone(window.QG_ICONES.ecrou20);
        ecrou.setAttribute("viewBox", "0 0 24 24"); ecrou.setAttribute("class", "ui-icone");
        const bouton = noeud("span", { class: "ui-btn calme icone cap-modele" }, ecrou, liste);
        function montrer() {
          const nom = "Model: " + (liste.selectedOptions[0]?.textContent || "scheduled");
          liste.setAttribute("aria-label", nom); bouton.title = nom;
          bouton.classList.toggle("on", liste.value !== prevu);
        }
        montrer();
        return bouton;
      }
      // Rien à envoyer quand VJ garde le modèle prévu.
      const modeleVoulu = (id, prevu) => (voulus.has(id) && voulus.get(id) !== prevu ? { modele: voulus.get(id) } : {});
      const boucle = window.CAP_BOUCLE({ ...opt.saisie, noeud, point, chevron, age, RELAIS, signal, choixModele, modeleVoulu,
        modeleActif: id => { const c = id && arbre?.projets.flatMap(p => p.actifs || []).find(x => x.id === id); return c ? servi(c) : null; },
        nom: id => { const p = arbre?.projets.find(x => x.id === id); return p ? nomProjet(p) : id === "autres" ? "No project" : window.QG_TOILE.nom?.(id) || (arbre ? id : ""); },
        converser: (id, neuf) => outils.aller("lanceur", { conversation: !neuf && arbre?.cartes.find(c => c.id === id)?.conversation || "kb-" + id }),
        change: () => { if (arbre) dessinerDirect(); flux.dispatchEvent(new Event("change")); } });
      travaille.el.append(boucle.enCours);
      const direct = noeud("div", { class: "cap-direct" }, boucle.choisir, travaille.el, boucle.resultats, attend.el, boucle.appris, projets);
      // Le suivi conserve les décisions, l’autonomie et l’historique, sans remplacer le canevas.
      const panneau = noeud("div", { class: "cap-decision", id: "cap-panneau" }, direct, fiche);
      const suivi = opt.suivi;
      suivi.setAttribute("aria-controls", panneau.id);
      suivi.setAttribute("aria-expanded", "false"); suivi.parentElement.classList.remove("cap-ouvert");
      suivi.onclick = () => basculerSuivi(direct.hidden);
      direct.hidden = true;
      ecran.append(panneau);
      function basculerSuivi(visible) {
        if (fiche.open) fermer();
        direct.hidden = !visible;
        if (visible) COMMUN.couche(direct, () => direct.isConnected && !direct.hidden, () => basculerSuivi(false));
        else COMMUN.retirer(direct);
        ecran.querySelector(".trajet").inert = visible;
        suivi.setAttribute("aria-expanded", String(visible)); suivi.parentElement.classList.toggle("cap-ouvert", visible);
        opt.selectionSuivi(visible);
        if (!visible) suivi.focus({ preventScroll: true });
      }
      opt.tete.parentElement.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !e.defaultPrevented && !direct.hidden && !fiche.open && !document.querySelector("dialog:modal")) {
          e.preventDefault(); basculerSuivi(false);
        }
      }, { signal });
      // Un seul observateur pour « En direct » et le canevas, même pendant une panne.
      const flux = new EventTarget();
      let expiration, retourCarte;
      const diffuser = () => flux.dispatchEvent(new Event("change"));
      function publierReleve(valide) {
        clearTimeout(expiration);
        dernierReleve = valide;
        // Page restée en veille : la relecture tranche, sans vider l’écran avant sa réponse.
        if (valide) expiration = setTimeout(relire, 25000);
        diffuser();
      }
      signal.addEventListener("abort", () => clearTimeout(expiration), { once: true });
      window.QG_TOILE.lier({ouvrirCarte: ouvrir, noeud, boucle, point, nomProjet, logoAgent, nomModele, lanceur, ouvrier, signal, RELAIS, temps, flux, age, sousAgents, espace: ecran, nav: opt.tete.querySelector("nav"),
        replier() { if (fiche.open || !direct.hidden) basculerSuivi(false); },
        arbre: () => dernierReleve ? arbre : false,
        prochainGeste: (id) => recent() ? gestesRecus?.[id] : null,
        ouvrirCalcul: () => outils.aller("lanceur", { conversation: "nouvelle:astro" }),
        ouvrirChat: (geste) => outils.aller("lanceur", {
          conversation: geste.fil, proposition: geste.question ? null : geste,
        }),
        detailAgent: (c, retour) => noeud("div", { class: "cap-corps-agent" },
          noeud("p", {}, (lancee(c) ? lancee(c) + ". " : "") + ouvrier(c) + " is working."),
          noeud("p", {}, [c.ouvrir_topic && nomSujet(c), c.fournisseur && "via " + via(c.fournisseur), c.source, c.action].filter(Boolean).join(" · ")),
          c.rattachement ? noeud("p", { class: "cap-absence" }, c.rattachement) : null,
          ...actionsTravail(c, true, retour)),
      });
      fiche.addEventListener("cancel", (e) => { e.preventDefault(); fermer(); });
      ecran.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !e.defaultPrevented && fiche.open && !document.querySelector("dialog:modal")) {
          e.preventDefault(); fermer();
        }
      }, { signal });

      const decisions = () => arbre.cartes.filter(c => c.groupe === "decider");
      const actifs = p => dernierReleve ? (p.actifs || []) : [];
      const confirmes = p => actifs(p).filter(a => !a.doute);
      const resultats = p => p.resultats || [];
      const recentes = p => resultats(p).filter(f => f.recent);
      const titreCourt = (c, p) => sansProjet(c.titre, nomProjet(p));
      function compte(p, cartes) {
        const travail = confirmes(p).length, attend = cartes.some(c => c.groupe === "decider");
        const incertain = !dernierReleve || !arbre.observation?.travail || cartes.some(c => c.etat === "inconnu" || c.etat === "travaille");
        return travail ? [0, "travaille", attend ? "Working · waiting for VJ" : "Working"]
          : attend ? [1, "decider", "Waiting for VJ"]
          : actifs(p).length ? [1, "attente", "To confirm"]
          : recentes(p).length ? [2, tonFin(recentes(p)[0]), "Just finished"]
          : incertain ? [3, "attente", "Incomplete report"] : [3, "attente", "Quiet"];
      }
      function feuille(p, c, genre) {
        const actif = genre === "actif", fini = genre === "fin", attendre = c.groupe === "decider";
        const choix = () => genre === "carte" ? ouvrir(c.id) : ouvrirEvenement(p, c, genre);
        const etat = actif ? c.doute || "Working" : fini ? FIN[c.etat] : attendre ? "Waiting for VJ" : ETATS[c.etat] || "Unknown status";
        return noeud("li", { class: "cap-feuille", "data-actuel": c.id === choisie ? "" : null },
          noeud("button", { class: "cap-carte cap-noeud", type: "button", "data-cle": c.id,
            "aria-current": c.id === choisie ? "true" : null, click: choix },
            point(actif && !c.doute ? "travaille" : fini ? tonFin(c) : attendre && !actif ? "decider" : "attente"),
            noeud("span", { class: "cap-noeud-texte" }, titreCourt(c, p)),
            noeud("span", { class: "cap-evenement-info" }, noeud("span", { class: "cap-info-lib" }, actif ? [lancee(c), ouvrier(c), c.doute].filter(Boolean).join(" · ") : etat),
              actif ? temps(c.debut) : fini ? temps(c.date, heure) : null),
            actif && !c.doute ? noeud("span", { class: "cap-cache" }, etat) : null));
      }
      function ramure(p, cartes, [rang, ton, statutProjet]) {
        const cle = "projet/" + p.id, ouvert = developpes.has(p.id);
        const courants = actifs(p), fins = resultats(p), attend = cartes.filter(c => c.groupe === "decider");
        const reste = cartes.filter(c => c.groupe !== "decider" && !identitesActives.has(c.id));
        const recent = recentes(p)[0];
        const visibles = rang < 3 ? recentes(p).slice(0, 2) : [];
        const historique = fins.filter(f => !visibles.includes(f));
        return noeud("li", { class: "cap-ramure", "data-actuel": vu === p.id && choisie ? "" : null },
          noeud("button", { class: "cap-troncon", type: "button", "data-cle": cle, "aria-expanded": String(ouvert), "aria-controls": ouvert ? "cap-complement-" + p.id : null,
            click: () => { ouvert ? developpes.delete(p.id) : developpes.add(p.id); dessiner(); } },
            point(ton), noeud("span", { class: "cap-projet-nom" }, nomProjet(p),
              p.type === "topic" ? noeud("small", { class: "cap-qualif" }, "Telegram topic") : null),
            noeud("span", { class: "cap-projet-etat" },
              noeud("span", { class: "cap-info-lib" }, statutProjet), rang === 2 && recent ? temps(recent.date) : null), chevron()),
          rang < 3 ? noeud("ul", { class: "cap-ramilles" }, ...courants.map(c => feuille(p, c, "actif")),
            ...attend.map(c => feuille(p, c, "carte")), ...visibles.map(c => feuille(p, c, "fin"))) : null,
          ouvert ? noeud("div", { class: "cap-complement", id: "cap-complement-" + p.id },
            (p.etape || p.prochaine || p.fini) ? noeud("dl", { class: "cap-etapes" },
              p.etape ? noeud("div", {}, noeud("dt", {}, "Reported step"), noeud("dd", {}, p.etape)) : null,
              p.prochaine ? noeud("div", {}, noeud("dt", {}, "Next step"), noeud("dd", {}, p.prochaine)) : null,
              p.fini ? noeud("div", {}, noeud("dt", {}, "Completion criteria"), noeud("dd", {}, p.fini)) : null) : null,
            reste.length || historique.length ? noeud("ul", { class: "cap-ramilles" },
              ...reste.map(c => feuille(p, c, "carte")), ...historique.map(c => feuille(p, c, "fin")))
              : !courants.length && !attend.length ? noeud("p", { class: "cap-absence" }, arbre.observation?.resultats ? "No results verified in this report." : "No results recorded.") : null) : null);
      }
      const absence = (texte) => noeud("p", { class: "cap-absence" }, texte);
      function dessinerDirect() {
        const enCours = arbre.projets.flatMap(p => actifs(p).filter(c => !boucle.connue(c.id)).map(c => [p, c])).sort((a, b) => !!a[1].doute - !!b[1].doute || (a[1].debut || Infinity) - (b[1].debut || Infinity));
        travaille.n.textContent = enCours.filter(([, c]) => !c.doute).length || "";
        const lances = boucle.fiches().some(f => ["cours", "verif", "prepare"].includes(f.phase));
        travaille.corps.replaceChildren(!enCours.length && lances ? "" : enCours.length ? noeud("ul", {}, ...enCours.map(([p, c]) => noeud("li", {},
          noeud("button", { type: "button", class: "cap-rang", "data-cle": c.id, "aria-current": c.id === choisie ? "true" : null, click: () => ouvrirEvenement(p, c, "actif") },
            point(c.doute ? "attente" : "travaille"), noeud("span", { class: "cap-rang-nom" }, nomProjet(p)),
            sujetChat(c)
              ? noeud("span", { class: "cap-rang-quoi" }, logoAgent(c.travaille || c.agent), " ", c.titre)
              : noeud("span", { class: "cap-rang-quoi" }, lanceur(c) ? lanceur(c) + " → " : null, logoAgent(c.travaille || c.agent, c.modele), " ", ouvrier(c), " · ", titreCourt(c, p)),
            c.doute ? noeud("span", { class: "cap-rang-doute" }, c.doute) : age(c.debut), chevron()),
          sousAgents(c)))) : absence(dernierReleve ? "No agents working. Start a request in Chat." : "Report interrupted. Current activity is unknown."));
        const cartes = decisions().filter(c => !boucle.connue(c.id) && !boucle.projet(c.projet).pause), n = boucle.aChoisir().length || cartes.length;
        suivi.lastChild.textContent = n || "";
        suivi.title = "Decisions, work in progress, and results";
        suivi.setAttribute("aria-label", n ? `To choose · ${n}` : "To choose");
        attend.el.hidden = !cartes.length;
        attend.n.textContent = cartes.length || "";
        attend.corps.replaceChildren(cartes.length ? noeud("ul", {}, ...cartes.map(c => {
          const p = arbre.projets.find(x => x.id === c.projet), quoi = c.question || (p ? titreCourt(c, p) : c.titre);
          return noeud("li", { class: "cap-rang", "data-actuel": c.id === choisie ? "" : null }, point("decider"), noeud("span", { class: "cap-rang-nom" }, p ? nomProjet(p) : "No project"),
            noeud("span", { class: "cap-rang-quoi" }, quoi), noeud("button", { type: "button", class: "ui-btn", "data-cle": c.id, "aria-label": "Reply: " + quoi, click: () => ouvrir(c.id) }, "Reply"));
        })) : absence("Nothing waiting for you."));
      }
      let identitesActives = new Set();
      function dessiner() {
        if (!arbre) return;
        const cle = ecran.contains(document.activeElement) ? document.activeElement.dataset.cle : null;
        identitesActives = new Set(arbre.projets.flatMap(p => actifs(p).map(c => c.id)));
        const parProjet = new Map(arbre.projets.map(p => [p.id, arbre.cartes.filter(c => c.projet === p.id)]));
        const branches = arbre.projets.map(p => [p, parProjet.get(p.id), compte(p, parProjet.get(p.id))]);
        branches.sort((a, b) => a[2][0] - b[2][0]
          || (a[2][0] === 2 ? recentes(b[0])[0].date - recentes(a[0])[0].date : 0));
        const calmes = branches.filter(b => b[2][0] === 3);
        const visibles = branches.filter(b => b[2][0] !== 3);
        const groupe = calmes.length ? noeud("li", { class: "cap-ensemble-calmes" },
          noeud("button", { class: "cap-troncon cap-calmes", type: "button", "data-cle": "calmes",
            "aria-expanded": String(calmesOuverts), "aria-controls": "cap-liste-calmes",
            click: () => { calmesOuverts = !calmesOuverts; dessiner(); } },
            point("attente"), noeud("span", { class: "cap-projet-nom" }, `Calmes (${calmes.length})`),
            noeud("span", { class: "cap-projet-etat" }), chevron()),
          noeud("ul", { class: "cap-ramures cap-liste-calmes", id: "cap-liste-calmes", hidden: calmesOuverts ? null : "" },
            ...(calmesOuverts ? calmes.map(args => ramure(...args)) : []))) : null;
        liste.replaceChildren(noeud("li", { class: "cap-racine" },
          noeud("ul", { class: "cap-ramures" }, ...visibles.map(args => ramure(...args)), groupe)));
        dessinerDirect();
        if (cle && !ecran.contains(document.activeElement)) viser(cle);
        const notes = [];
        if (!arbre.observation?.travail) notes.push("Partial observation");
        if (!arbre.observation?.resultats) notes.push("Partial history");
        statut.textContent = panne || notes.join(" · ");
      }
      /* Le même identifiant peut vivre en haut et dans les projets repliés : la première cible visible gagne. */
      function viser(...cles) {
        const cibles = [...direct.querySelectorAll("[data-cle]")].filter(x => x.checkVisibility());
        for (const cle of [...cles, "projets"]) { const e = cibles.find(x => x.dataset.cle === cle); if (e) return e.focus({ preventScroll: true }); }
      }
      function ouvrirEvenement(p, c, genre) {
        choisie = c.id; vu = p.id; carte = null; suite = null; confirme = null;
        evenement = { p, c, genre }; placer(); dessiner(); dessinerEvenement();
        fiche.querySelector(".cap-fermer")?.focus({ preventScroll: true });
      }
      const versChat = (conversation, nom) => /^[A-Za-z0-9_:-]{1,120}$/.test(conversation || "")
        ? noeud("button", { type: "button", class: "cap-act ui-btn", click: () => outils.aller("lanceur", { conversation }) }, nom) : null;
      function actionsTravail(c, enCours, retour) {
        const lien = enCours && dernierReleve && LIEN_TOPIC.test(c.ouvrir_topic) ? c.ouvrir_topic : null;
        const ouvrirTopic = lien ? noeud("a", { class: "cap-act ui-btn fort", href: lien, target: "_blank", rel: "noopener noreferrer" }, "Open topic") : null;
        const parler = versChat(c.conversation, enCours ? "Message the agent" : "Open conversation");
        return [ouvrirTopic || parler ? noeud("div", { class: "cap-actions" }, ouvrirTopic, parler) : null,
          enCours ? noeud("p", { class: "cap-absence" }, parler ? "Opening the conversation leaves your draft untouched." : "No conversation available here.") : null,
          (enCours && /^t_[0-9a-f]{8}$/.test(c.id)) || c.carte ? noeud("button", { type: "button", class: "cap-act ui-btn", click: () => { retourCarte = retour; ouvrir(c.carte || c.id); } }, "View Kanban card") : null];
      }
      function dessinerEvenement() {
        const { p, c, genre } = evenement, enCours = genre === "actif";
        fiche.setAttribute("aria-label", enCours ? "Observed work" : "Verified result");
        fiche.replaceChildren(tete(nomProjet(p)), noeud("div", { class: "cap-corps" },
          noeud("h3", { class: "cap-titre" }, c.titre),
          noeud("p", { class: "cap-evenement-etat" }, enCours ? c.doute || "Working" : FIN[c.etat], " · ", temps(enCours ? c.debut : c.date, heure)),
          enCours ? noeud("p", {}, [lancee(c), ouvrier(c) + " travaille", servi(c), nomSujet(c)].filter(Boolean).join(" · ")) : null,
          noeud("p", {}, c.source), enCours && c.debut ? noeud("p", {}, depuis(c.debut), c.action ? " · " + c.action : null) : null,
          enCours && c.sous_agents?.length ? noeud("h4", {}, pluriel(c.sous_agents.length, "subagent working", "subagents working")) : null, enCours ? sousAgents(c) : null,
          p.etape ? noeud("p", {}, "Reported step: " + p.etape) : null,
          c.rattachement ? noeud("p", { class: "cap-absence" }, c.rattachement) : null,
          ...actionsTravail(c, enCours)));
      }

      /* ---------- fiche ---------- */
      function placer() {
        if (!choisie) { COMMUN.retirer(fiche); if (fiche.open) fiche.close(); return; }
        if (LARGE.matches || (direct.hidden && evenement)) { if (fiche.matches(":modal")) fiche.close(); fiche.setAttribute("open", ""); }   // l'attribut seul : ne vole pas le focus
        else if (!fiche.matches(":modal")) { fiche.removeAttribute("open"); fiche.showModal(); }
        COMMUN.couche(fiche, () => fiche.isConnected && fiche.open, fermer);
      }
      function fermer() {
        const id = choisie;
        choisie = null; carte = null; suite = null; evenement = null;
        COMMUN.retirer(fiche); if (fiche.open) fiche.close();
        dessiner();
        viser(id, "projet/" + vu);
        const retour = retourCarte;
        retourCarte = null;
        retour?.();
      }
      function ouvrir(id, discret) {
        choisie = id; carte = null; suite = null; confirme = null; evenement = null;
        fiche.setAttribute("aria-label", "Decision");
        const p = arbre && (arbre.projets.find(x => actifs(x).some(a => a.id === id) || resultats(x).some(f => f.id === id)) || arbre.cartes.find(c => c.id === id));
        if (p) { vu = p.projet || p.id; developpes.add(vu); }
        fiche.replaceChildren(tete("Loading card…"));
        if (!(discret && !LARGE.matches)) placer(); else choisie = null;
        dessiner();
        if (choisie) lireCarte();
      }
      const tete = (...texte) => noeud("div", { class: "cap-fiche-tete" }, noeud("p", {}, ...texte),
        noeud("button", { type: "button", class: "ui-btn calme icone cap-fermer", title: "Close", "aria-label": "Close", click: fermer }, icone(window.QG_ICONES.fermer20)));
      const probleme = (c) => (c === 401 ? "Session expired. Sign in to the dashboard again." : c === 404 ? "This card no longer exists." : "The card service is not responding.");
      async function lireCarte(message) {
        const id = choisie, tour = ++demande;
        try {
          const r = await fetch(API + "?carte=" + encodeURIComponent(id), { cache: "no-store", signal });
          if (!r.ok) throw new Error(String(r.status));
          const lue = (await r.json()).carte;
          if (id !== choisie || tour !== demande) return;
          const avant = carte, texte = JSON.stringify(lue);
          if (avant && texte === brut && !message) return;
          if (avant && !message && document.activeElement?.matches("option") && fiche.contains(document.activeElement)) return;   // liste ouverte : relue au prochain tour
          brut = texte;
          if (avant && avant.version !== lue.version && (brouillons.has(id) || confirme) && !message) message = { ton: "alerte", texte: "The card just changed. Review it before deciding. Your draft is saved." };
          carte = lue;
          dessinerFiche(message);
        } catch (e) {
          if (signal.aborted || id !== choisie || tour !== demande) return;
          if (carte) { if (message) dire(message); return; }
          fiche.replaceChildren(tete("Card unavailable"), noeud("div", { class: "cap-corps" }, noeud("p", { role: "alert" }, probleme(+e.message)),
            noeud("button", { type: "button", class: "mp-cap-entree ui-btn", click: () => lireCarte() }, "Retry")));
        }
      }
      function dire(m) {
        const z = fiche.querySelector(".cap-message");
        if (z) { z.dataset.ton = m.ton || ""; z.textContent = m.texte; }
      }
      /* une carte en cours n'accepte qu'une consigne : le titre et l'énoncé corrigés attendent dans le brouillon */
      function changements() {
        const b = brouillons.get(carte.id) || {}, c = {}, libre = carte.statut !== "running";
        if (libre && b.titre != null && b.titre.trim() && b.titre.trim() !== carte.titre) c.titre = b.titre.trim();
        if (libre && b.enonce != null && b.enonce !== carte.enonce) c.enonce = b.enonce;
        if (b.consigne && b.consigne.trim()) c.consigne = b.consigne.trim();
        return c;
      }
      /* le serveur a changé un texte que VJ corrigeait : rien ne part avant qu'il ait choisi */
      function conflits() {
        const b = brouillons.get(carte.id), c = changements();
        return b ? ["titre", "enonce"].filter((k) => k in c && b.base[k] !== carte[k]) : [];
      }
      function noter(id, cle, valeur) {
        const b = brouillons.get(id) || { base: {} };
        if (b[cle] == null) b.base[cle] = carte[cle];
        b[cle] = valeur;
        if (valeur === (carte[cle] || "")) delete b[cle];
        if (["titre", "enonce", "consigne"].some((k) => b[k] != null)) brouillons.set(id, b); else brouillons.delete(id);
      }
      function champ(nom, cle, valeur, attrs, tag) {
        const e = noeud(tag || "textarea", Object.assign({ id: "cap-" + cle, "data-champ": cle }, attrs));
        e.value = (brouillons.get(carte.id) || {})[cle] ?? valeur;
        e.addEventListener("input", () => {
          if (cle === "titre" && /[\r\n]/.test(e.value)) e.value = e.value.replace(/[\r\n]+/g, " ");
          noter(carte.id, cle, e.value);
          actions();
        });
        if (cle === "titre") e.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && !ev.isComposing) ev.preventDefault(); });
        e.readOnly = occupe === carte.id;
        return noeud("div", { class: "cap-champ" }, noeud("label", { for: "cap-" + cle, class: cle === "titre" ? "cap-cache" : null }, nom), e);
      }
      function choisir(choix) { confirme = choix; actions(); const e = fiche.querySelector(".cap-act"); if (e) e.focus(); }
      function actions() {
        const z = fiche.querySelector(".cap-actions");
        if (!z || !carte) return;
        if (document.activeElement?.closest("select") && z.contains(document.activeElement) && !occupe) return;   // liste ouverte : la redessiner la refermerait
        const tenu = z.contains(document.activeElement) ? document.activeElement.textContent : null;
        remplir(z);
        const e = tenu && [...z.querySelectorAll("button:not(:disabled)")].find((x) => x.textContent === tenu);
        if (e) e.focus({ preventScroll: true });
      }
      function remplir(z) {
        const modifie = Object.keys(changements()).length > 0, s = carte.statut;
        const b = (txt, cls, fn) => noeud("button", { type: "button", class: "cap-act ui-btn " + cls, disabled: occupe ? "" : null, click: fn }, txt);
        const out = [];
        if (carte.groupe === "fait") { z.hidden = !suite; if (suite) z.replaceChildren(b("Next decision", "fort", () => ouvrir(suite))); return; }
        z.hidden = false;
        if (!RELAIS) { z.replaceChildren(noeud("p", {}, "Connect to H3 Deck to make a decision.")); return; }
        if (conflits().length) {
          const trancher = (fn) => () => { const b = brouillons.get(carte.id); fn(b); dessinerFiche(); const e = fiche.querySelector(".cap-act:not(:disabled)"); if (e) e.focus(); };
          z.replaceChildren(noeud("p", {}, "The card changed while you were writing. Which version should be kept?"),
            b("Keep my draft", "", trancher((x) => { x.base.titre = carte.titre; x.base.enonce = carte.enonce; })),
            b("Use the new version", "", trancher(() => { noter(carte.id, "titre", carte.titre); noter(carte.id, "enonce", carte.enonce); })));
          return;
        }
        if (confirme === "refuser") {
          z.replaceChildren(noeud("p", {}, "Rejecting archives the card, deletes its temporary workspace, and unblocks dependent steps. This is difficult to undo."),
            b("Oui, refuser", "danger", () => envoyer("refuser")), b("Keep card", "", () => choisir(null)));
          return;
        }
        if (suite && !modifie) out.push(b("Next decision", "fort", () => ouvrir(suite)));
        if (s === "running") {
          const consigne = b("Send instructions", "fort", () => envoyer("enregistrer")), p = arbre?.projets.find(x => actifs(x).some(a => a.id === carte.id));
          consigne.disabled = occupe || !modifie;
          out.push(consigne);
          if (p) out.push(b("Follow agent", "", () => ouvrirEvenement(p, actifs(p).find(a => a.id === carte.id), "actif")));
        } else {
          const attend = carte.acceptee;
          if (attend) out.push(noeud("p", {}, "Already approved. It will start after the previous steps finish."));
          if (s !== "review" && carte.etat !== "file" && !attend) {
            const argent = carte.depense || confirme === "depense", modele = choixModele(carte.id, carte.modele || "");
            if (modele) modele.querySelector("select").disabled = !!occupe;
            if (argent) out.push(b("Start at $0", suite ? "" : "fort", () => envoyer("lancer", "non")), b("Start and approve spending", "argent", () => envoyer("lancer", "oui")));
            else out.push(b(modifie ? "Save and start" : "Start", suite ? "" : "fort", () => envoyer("lancer")));
            if (modele) out.push(modele);
          }
          if (modifie) out.push(b("Save", "", () => envoyer("enregistrer")));
          if (s !== "review" && s !== "scheduled") out.push(b("Set aside", "calme", () => envoyer("reporter")));
          out.push(b("Reject and archive…", "calme", () => choisir("refuser")));
        }
        z.replaceChildren(...out);
      }
      async function envoyer(action, depense) {
        if (occupe) return;
        const id = carte.id, nom = carte.titre, rang = decisions().map((c) => c.id), mots = changements();
        occupe = id; demande++;   // une lecture partie avant l'envoi ne doit plus redessiner la fiche
        actions(); fiche.setAttribute("aria-busy", "true");
        fiche.querySelectorAll("[data-champ]").forEach((e) => { e.readOnly = true; });
        dire({ texte: { lancer: "Lancement…", enregistrer: "Saving…", reporter: "Setting aside…", refuser: "Classement…" }[action] });
        let code = 0, rep = {};
        try {
          const r = await fetch(RELAIS + "/cap", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
            body: JSON.stringify(Object.assign({ action, carte: id, version: carte.version }, mots, depense ? { depense } : {}, action === "lancer" ? modeleVoulu(id, carte.modele || "") : {})) });
          code = r.status; rep = await r.json();
        } catch (e) { /* le message dit de relire : l'écriture a pu passer */ }
        occupe = null;
        const ok = code === 200 && rep.ok, b = brouillons.get(id);
        if (ok && b) { for (const k of Object.keys(mots)) delete b[k]; if (!["titre", "enonce", "consigne"].some((k) => b[k] != null)) brouillons.delete(id); }
        if (signal.aborted) return;
        if (ok) { confirme = null; if (action === "lancer") voulus.delete(id); }
        fiche.removeAttribute("aria-busy");
        fiche.querySelectorAll("[data-champ]").forEach((e) => { e.readOnly = false; });
        if (ok) {
          if (action === "lancer") return outils.aller("lanceur", { conversation: "kb-" + id });   // la demande partie, puis sa réponse
          await relire();
          if (action !== "enregistrer" && choisie === id) { const reste = decisions().map((c) => c.id).filter((i) => i !== id); suite = rang.slice(rang.indexOf(id) + 1).find((i) => reste.includes(i)) || reste[0] || null; }
          if (choisie === id) await lireCarte({ ton: "ok", texte: rep.message || "C'est fait." }); else actions();
          return;
        }
        const texte = rep.erreur || (code === 401 ? "Session expired. Sign in again. Your draft is kept on this page." : "No confirmation. The card has been reloaded. Check its status before retrying.");
        if (choisie !== id || !carte) { panne = "« " + nom + " » : " + texte; dessiner(); actions(); return; }
        if (rep.depense) { confirme = "depense"; dire({ ton: "alerte", texte }); actions(); return; }
        if (code !== 400 && code !== 429) await lireCarte({ ton: "ko", texte }); else dire({ ton: "ko", texte });
        actions();
      }
      function dessinerFiche(message) {
        const actif = fiche.contains(document.activeElement) ? document.activeElement : null;
        const bouton = actif && actif.classList.contains("cap-act") ? actif.textContent : null;
        const cle = actif && actif.dataset.champ, sel = cle ? [actif.selectionStart, actif.selectionEnd] : null;
        const c = carte, ligne = arbre && arbre.cartes.find((x) => x.id === c.id), p = arbre && arbre.projets.find((x) => (ligne ? x.id === ligne.projet : (x.faits || []).some((f) => f.id === c.id)));
        const fige = c.statut === "running" || c.groupe === "fait";
        const heurt = conflits(), garde = c.statut === "running" && brouillons.get(c.id);
        const qui = c.etat === "travaille" ? nomAgent(c.agent) + " is working on it" : (ETATS[c.etat] || "unknown status").toLowerCase();
        const plier_ = (titre, n, contenu) => (n ? noeud("details", { class: "cap-repli" }, noeud("summary", {}, chevron(), titre, noeud("span", { class: "cap-n" }, String(n))), contenu) : null);
        const pos = fiche.querySelector(".cap-corps") ? fiche.querySelector(".cap-corps").scrollTop : 0;
        const replis = new Set([...fiche.querySelectorAll("details[open][data-repli]")].map(e => e.dataset.repli));
        if (cle === "enonce" || cle === "titre") replis.add("brief");
        if (cle === "consigne") replis.add("consigne");
        const repli = (id, titre, ...contenu) => noeud("details", { class: "cap-repli", "data-repli": id, open: replis.has(id) ? "" : null }, noeud("summary", {}, chevron(), titre), ...contenu);
        const structure = c.decision && typeof c.decision === "object" ? c.decision : {};
        const question = c.groupe === "decider" ? questionDecision(c, structure) : null;
        const reco = texteDecision(structure.recommandation) || [...lignesDecision(c.raison), ...lignesDecision(c.enonce)].map(l => l.match(/^recommandation\s*:\s*(\S.*)$/i)?.[1]).find(Boolean) || "";
        const frais = c.depense || confirme === "depense";
        const prerequis = ligne?.attend || [];
        const depart = prerequis.length ? "Waits for the previous steps." : "Sends the card to the agent.";
        const enRevue = c.statut === "review";
        const choix = [...(!enRevue && c.etat !== "file" && !c.acceptee ? frais ? [
            ["sans_depense", "No spending", depart + " No payment is authorized."],
            ["depense", "With spending", depart + " At the amount listed on the card, if specified."]
          ] : [["lancer", "Start", depart]] : []),
          ...(!enRevue && c.statut !== "scheduled" ? [["reporter", "Set aside", "Leaves the card available to resume."]] : []),
          ["refuser", "Reject", "Archives the card after confirmation. This is difficult to undo."]];
        const cites = optionsDecision(c, structure);
        const lignes = cites.length ? cites : choix.map(([id, nom, def]) => [nom, texteDecision(structure.consequences && structure.consequences[id]) || def]);
        const consequences = noeud("dl", { class: "cap-consequences" }, ...lignes.map(([nom, effet]) => noeud("div", { class: "cap-choix-source" }, noeud("dt", {}, nom), noeud("dd", {}, effet))));
        const pied = noeud("div", { class: "cap-pied" }, noeud("p", { class: "cap-message", role: "status" }), noeud("div", { class: "cap-actions" }));
        fiche.replaceChildren(
          tete((p ? nomProjet(p) + ", " : "") + qui + " ", c.etat === "travaille" && c.debut ? depuis(c.debut) : null),
          noeud("div", { class: "cap-corps" },
            heurt.length ? noeud("section", { class: "cap-demande", "data-g": "decider" }, noeud("h4", {}, "New version on the card"), ...heurt.map((k) => noeud("p", {}, (k === "titre" ? "Titre : " : "Brief: ") + (c[k] || "vide")))) : null,
            garde && (garde.titre != null || garde.enonce != null) ? noeud("p", { class: "cap-garde" }, "An agent took the card before your edits. Your edits remain on this page.") : null,
            question ? noeud("section", { class: "cap-demande", "data-g": "decider" }, noeud("h3", { class: "cap-titre" }, question.extrait),
              question.extrait === c.titre ? null : noeud("p", { class: "cap-titre-carte" }, c.titre),
              question.complet ? repli("question", "Full question", noeud("p", { class: "cap-lu" }, question.complet)) : null,
              reco ? noeud("p", {}, "Recommandation : ", reco) : null,
              LARGE.matches ? consequences : repli("choix", "Effect of each choice", consequences)) : noeud("h3", { class: "cap-titre" }, c.titre),
            LARGE.matches ? pied : null,
            c.raison && c.groupe !== "fait" ? repli("motif", c.groupe === "bloque" ? "Blocker" : "Reason for this card", noeud("p", { class: "cap-lu" }, avecLiens(c.raison))) : null,
            c.resultat ? noeud("section", { class: "cap-demande" }, noeud("h4", {}, "Result"), noeud("p", {}, avecLiens(c.resultat))) : null,
            /^t_[0-9a-f]{8}$/.test(c.id) ? noeud("p", {}, noeud("button", { type: "button", class: "mp-cap-entree ui-btn", click: () => outils.aller("lanceur", { conversation: ligne?.conversation || "kb-" + c.id }) }, "Open conversation")) : null,
            repli("brief", fige ? "Read brief" : "Read or edit brief", ...(fige ? [noeud("p", { class: "cap-lu" }, avecLiens(c.enonce || "No brief."))] : [
              champ("Title", "titre", c.titre, { rows: "1", maxlength: "200", class: "cap-titre" }), champ("Brief for the agent", "enonce", c.enonce, { rows: "8", maxlength: "20000", placeholder: "Describe what the agent should do and how to tell when it is done." })])),
            c.groupe === "fait" ? null : repli("consigne", "Add instructions", champ("Instructions for the agent", "consigne", "", { rows: "3", maxlength: "4000" })),
            plier_("Related steps", c.liens.length, noeud("ul", {}, ...c.liens.map((l) => noeud("li", {}, noeud("button", { type: "button", class: "cap-lien", click: () => ouvrir(l.id) }, noeud("span", {}, l.avant ? "Before" : "After"), l.titre))))),
            plier_("Conversation", c.mots.length, noeud("ul", {}, ...c.mots.map((m) => noeud("li", { class: "cap-mot" }, noeud("span", {}, (m.auteur === "default" ? "Hermes" : m.auteur) + ", " + heure.format(m.date * 1000)), noeud("p", {}, avecLiens(m.texte)))))),
            noeud("p", { class: "cap-ident" }, "Kanban " + c.id)),
          ...(!LARGE.matches ? [pied] : []));
        actions();
        if (message) dire(message);
        fiche.querySelector(".cap-corps").scrollTop = pos;
        if (cle) { const e = fiche.querySelector('[data-champ="' + cle + '"]'); if (e) { e.focus({ preventScroll: true }); e.setSelectionRange(sel[0], sel[1]); } }
        else if (bouton && !message) { const e = [...fiche.querySelectorAll(".cap-act:not(:disabled)")].find((x) => x.textContent === bouton); if (e) e.focus({ preventScroll: true }); }
        else if (message && actif) { const e = fiche.querySelector(".cap-act:not(:disabled)"); if (e) e.focus({ preventScroll: true }); }
      }

      /* ---------- relecture ---------- */
      function actualiserEvenement() {
        if (evenement?.genre !== "actif") return;
        const p = arbre.projets.find(p => actifs(p).some(c => c.id === evenement.c.id));
        const c = dernierReleve && p && actifs(p).find(c => c.id === evenement.c.id);
        if (c) {
          const change = JSON.stringify([p.id, p.nom, p.etape, c]) !== JSON.stringify([evenement.p.id, evenement.p.nom, evenement.p.etape, evenement.c]);
          if (!change && !fiche.querySelector(".cap-non-confirme")) return;
          const foyer = fiche.contains(document.activeElement) ? document.activeElement.textContent : null;
          evenement = { p, c, genre: "actif" }; vu = p.id;
          dessinerEvenement();
          if (foyer !== null) ([...fiche.querySelectorAll("button, a")].find(e => e.textContent === foyer) || fiche.querySelector(".cap-fermer"))?.focus({ preventScroll: true });
        } else if (!fiche.querySelector(".cap-non-confirme")) {
          const tenu = fiche.contains(document.activeElement);
          fiche.replaceChildren(tete(nomProjet(evenement.p)), noeud("div", { class: "cap-corps cap-non-confirme" },
            noeud("h3", { class: "cap-titre" }, evenement.c.titre), noeud("p", {}, "This work is no longer confirmed in the latest report.")));
          if (tenu) fiche.querySelector(".cap-fermer")?.focus({ preventScroll: true });
        }
      }

      const pret = () => [travaille, attend].forEach(v => v.el.setAttribute("aria-busy", "false"));
      let lectureEnCours = false;
      async function relire() {
        if (lectureEnCours || signal.aborted) return;
        lectureEnCours = true;
        try {
          const r = await (RELAIS && RELAIS !== API.slice(0, -4)
            ? fetch(RELAIS + "/cap", { method: "POST", credentials: "same-origin", cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
              headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "lire_activite" }) })
            : fetch(API + "?projet=activite", { cache: "no-store", signal }));
          if (!r.ok) throw new Error(String(r.status));
          const texte = await r.text();
          if (signal.aborted) return;
          rates = 0; vuLe = Date.now();
          if (texte === empreinte && dernierReleve && arbre) { publierReleve(true); return; }
          const { prochains_gestes, ...lu } = JSON.parse(texte);
          if (!lu.observation || !Array.isArray(lu.projets) || !Array.isArray(lu.cartes)) throw new Error("incompatible report");
          if (!empreinte) panne = "";   // vide = la lecture d'avant avait échoué
          gestesRecus = prochains_gestes;
          empreinte = texte; arbre = lu; window.BRIQUES.ecrire("qg.copie.activite", { t: Date.now(), lu }); publierReleve(true);
          pret();
          actualiserEvenement();
          dessiner();
        } catch (e) {
          if (signal.aborted) return;
          if (e.message !== "401") {
            if (++rates < 2) setTimeout(relire, 1500);
            if (rates < 2 || arbre && recent()) return;
          } else gestesRecus = null;
          pret();
          const mot = e.message === "401" ? "Session expired. Sign in to the dashboard again." : arbre ? "Report interrupted. The information may be out of date." : "Kanban is not responding.";
          panne = mot; statut.textContent = mot; empreinte = ""; publierReleve(false);
          if (arbre) { actualiserEvenement(); dessiner(); }
          if (!arbre) travaille.corps.replaceChildren(noeud("button", { type: "button", class: "mp-cap-entree ui-btn", click: relire }, "Retry"));
        } finally { lectureEnCours = false; }
      }
      const battre = () => {
        if (document.hidden || occupe || signal.aborted) return;
        ecran.querySelectorAll("[data-depuis]").forEach((e) => {
          const valeur = (e.hasAttribute("data-bref") ? bref : duree)(+e.dataset.depuis);
          if (e.textContent !== valeur) e.textContent = valeur;
        });
        relire(); boucle.lire(); if (choisie && carte) lireCarte();
        if (RELAIS && !modeles.length) lireModeles();
      };
      // Le premier affichage ne dépend ni du catalogue des modèles ni du prochain relevé.
      if (boucle.pret()) boucle.dessiner();
      if (arbre) { pret(); dessiner(); }
      if (opt.decisions) basculerSuivi(true);
      const tic = setInterval(battre, 10000);
      document.addEventListener("visibilitychange", battre, { signal });
      const basculer = () => { placer(); dessiner(); if (carte) dessinerFiche(); };
      LARGE.addEventListener("change", basculer);
      this._fin = () => { if (fermerCarte) fermerCarte(); statut.remove(); fin.abort(); clearInterval(tic); LARGE.removeEventListener("change", basculer); COMMUN.retirer(fiche); if (fiche.open) fiche.close(); choisie = null; ecran.classList.remove("cap-espace"); };
      /* Notification touchée, /activite?voir=<id> : l'élément précis, relu d'abord car la copie locale peut dater. */
      function montrerCible(id) {
        if (fiche.open || direct.hidden) basculerSuivi(true);
        if (boucle.montrer(id)) return true;
        if (/^t_/.test(id)) { ouvrir(id); return true; }
        const p = arbre?.projets.find(x => resultats(x).some(f => f.id === id));
        if (p) ouvrirEvenement(p, resultats(p).find(f => f.id === id), "fin");
        return !!p;
      }
      function direNotification(id, corps) {
        choisie = id; carte = null; evenement = null;
        fiche.setAttribute("aria-label", "Notification");
        fiche.replaceChildren(tete("Notification"), noeud("div", { class: "cap-corps" }, corps));
        placer();
      }
      async function viserNotification(id, activite, lu) {
        /* D'abord ce que l'appareil sait déjà : la fiche s'ouvre sans attendre le réseau. */
        const vite = montrerCible(id);
        let touche = false;
        ecran.addEventListener("pointerdown", () => { touche = true; }, { once: true, signal });
        if (!vite) direNotification(id, noeud("p", { role: "status" }, "Ouverture…"));
        await activite;
        for (let n = 0; n < 8 && !(await lu); n++) {
          await new Promise(r => setTimeout(r, 250));
          lu = boucle.lire();
        }
        if (signal.aborted) return;
        /* retiré ici seulement : une page rechargée avant l'affichage garde ainsi sa cible */
        const adresse = new URL(location.href);
        adresse.searchParams.delete("voir");
        COMMUN.remplacer(adresse);
        if (vite) { if (!touche && !fiche.open) boucle.montrer(id); return; }   // le relevé neuf a pu la déplacer
        if (choisie !== id) return;   // refermée pendant l'attente
        if (!montrerCible(id)) direNotification(id, noeud("p", {}, "Item not found. It may already be resolved. Other items are still available."));
      }
      const activite = relire(), idees = boucle.lire(), vise = new URLSearchParams(location.search).get("voir");
      if (RELAIS) lireModeles();
      if (vise) viserNotification(vise, activite, idees);
    },
    demonter() { if (this._fin) this._fin(); this._fin = null; },
  };
})();
