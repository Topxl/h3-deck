/* Une seule surface, du portefeuille jusqu’à la preuve. Toute écriture exige une prévision confirmée. */
(() => {
  "use strict";
  const etats = {
    acte: "Decided",
    faire: "To do",
    pret: "Ready",
    actif: "In progress",
    valide: "Done with evidence",
    bloque: "Blocked",
    vj: "Waiting for VJ",
    ecarte: "Dismissed",
    inconnu: "Unknown",
    incertain: "Unknown activity",
    termine: "Evidence to review",
    triage: "Needs triage",
    pause: "En pause",
    revue: "To review",
    file: "Queued",
  };
  const valeurs = Object.values,
    cles = Object.keys,
    couples = Object.entries;
  const texte = (s) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const svg = (tag, attrs, ...enfants) => {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of couples(attrs)) e.setAttribute(k, v);
    e.append(...enfants);
    return e;
  };
  const icones = {
    fermer: window.QG_ICONES.fermer,
    renommer: window.QG_ICONES.renommer,
    dissocier: window.QG_ICONES.dissocier,
    masquer: window.QG_ICONES.masquer,
    plus: window.QG_ICONES.plus,
    chercher: window.QG_ICONES.chercher,
    avant: window.QG_ICONES.retour,
    apres: window.QG_ICONES.suivant,
    passe: window.QG_ICONES.passe,
    ouvrir: window.QG_ICONES.agrandir,
    reduire: window.QG_ICONES.reduire,
    cadrer: window.QG_ICONES.cadrer,
    valider: window.QG_ICONES.valider,
    retour: window.QG_ICONES.annuler,
    actions: window.QG_ICONES.menu,
    epingle: window.QG_ICONES.epingle,
    lienExterne: window.QG_ICONES.lienExterne,
    dossier: window.QG_ICONES.dossier,
    valider: window.QG_ICONES.valider,
    reglage: window.QG_ICONES.reglage,
    eclair: window.QG_ICONES.eclair,
    sortir: window.QG_ICONES.sortir,
    taille: window.QG_ICONES.taille,
    taches: window.QG_ICONES.taches,
    mobile: window.QG_ICONES.mobile,
    calcul: window.QG_ICONES.calcul,
    pause: window.QG_ICONES.pause,
    reprendre: window.QG_ICONES.simuler,
  };
  const dessin = code => svg("svg", { viewBox: "0 0 24 24", "aria-hidden": true, class: "ui-icone" },
    svg("path", { d: icones[code] }));
  async function lireCarte(RELAIS, partie, projet, signal) {
    const r = await fetch(RELAIS + "/cap", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "lire_carte_projet",
        partie,
        projet: partie !== "accueil" ? projet : undefined,
      }),
    });
    if (!r.ok) throw Error(String(r.status));
    const { carte, carte_gzip } = await r.json();
    if (carte) return carte;
    const flux = new Blob([Uint8Array.from(atob(carte_gzip), (c) => c.charCodeAt(0))])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return new Response(flux).json();
  }
  // L’en-tête et le canevas partagent la même lecture, y compris pendant le chargement.
  // Dernière lecture gardée sur l’appareil : la page revient avec son contenu, puis se met à jour en place.
  const COPIES = ["accueil", "boucle", "activite"].map(nom => "qg.copie." + nom);
  let enCours, dernier = window.BRIQUES.lire(COPIES[0]).lu, recu = 0;
  function accueil(relais) {
    if (!enCours) enCours = lireCarte(relais, "accueil", undefined, AbortSignal.timeout(15000))
      .then(lu => { dernier = lu; recu = Date.now(); window.BRIQUES.ecrire(COPIES[0], { lu }); return lu; })
      .catch(e => {
        if (e.message === "401") { dernier = undefined; for (const cle of COPIES) window.BRIQUES.ecrire(cle, {}); }
        throw e;
      })
      .finally(() => { enCours = null; });
    return enCours;
  }
  const familles = JSON.parse(document.getElementById("familles-projets").textContent);
  const nomsCourts = JSON.parse(document.getElementById("noms-projets").textContent);
  const principaux = new Set(familles.flatMap(f => f[3].split(" ")).filter(Boolean));
  const categories = new Map();
  const configGroupes = JSON.parse(document.getElementById("groupes-projets")?.textContent || "{}");
  const groupesProjets = Object.entries(configGroupes.groupes || {});
  const archives = new Set(configGroupes.archives || []);
  const projetDuSite = new Map([
    ...groupesProjets.flatMap(([id, g]) => g.sites.map(site => [site, id])),
  ]);
  const siteDuProjet = configGroupes.sitesDesProjets || {};
  const rattachements = new Map(groupesProjets.filter(([, g]) => !g.dossier)
    .flatMap(([id, g]) => g.projets.map(p => [p, id])));
  const groupesDossiers = groupesProjets.filter(([, g]) => g.dossier);
  const idDossier = groupe => groupe === "automatisation-web" ? "pile:web" : "pile:" + groupe;
  for (const [nom, racines, enfants] of familles) {
    for (const id of [racines, ...valeurs(enfants)].join(" ").split(" ")) categories.set(id, nom);
  }
  const court = p => Object.hasOwn(nomsCourts, p.id) ? nomsCourts[p.id] : p.nom;
  // Ce qui nomme un projet ; la famille ne nomme que ses projets principaux.
  const titresDe = p => [court(p), p.nom, p.id, ...(p.alias || []), principaux.has(p.id) ? categories.get(p.id) : ""];
  function catalogue(relais) {
    const ranger = lu => lu.projets.map(p => ({id: p.id, nom: court(p), categorie: categories.get(p.id), titres: titresDe(p)}))
      .sort((a, b) => principaux.has(b.id) - principaux.has(a.id));
    return dernier && Date.now() - recu < 30000 ? ranger(dernier) : accueil(relais).then(ranger);
  }
  function ancrerMenu(dialogue, rect) {
    const marge = COMMUN.jeton("f8"), largeur = dialogue.offsetWidth, hauteur = dialogue.offsetHeight;
    const {clientWidth, clientHeight} = document.documentElement;
    const centre = rect.left + (rect.width - largeur) / 2;
    const x = Math.max(marge, Math.min(centre, clientWidth - largeur - marge));
    const dessous = rect.bottom + marge;
    const y = dessous + hauteur <= clientHeight ? dessous : rect.top - hauteur - marge;
    const haut = Math.max(marge, Math.min(y, clientHeight - hauteur - marge));
    dialogue.style.setProperty("--menu-x", x + "px");
    dialogue.style.setProperty("--menu-y", haut + "px");
  }
  function menuDepuis(ancre, parent, nom, ...actions) {
    const menu = document.createElement("dialog");
    menu.className = "mp-tri mp-contextuel mp-menu-app ui-actions-menu";
    menu.setAttribute("aria-label", nom);
    menu.append(...actions.filter(Boolean));
    const fin = new AbortController(), rameau = ancre.dataset.rameau;
    const zone = ancre.closest("dialog") || parent;
    const retrouver = () => ancre.isConnected ? ancre : rameau ? zone.querySelector(`[data-rameau="${CSS.escape(rameau)}"]`) : null;
    const caler = () => {
      const b = retrouver();
      if (b) ancrerMenu(menu, b.getBoundingClientRect());
    };
    const mesure = new ResizeObserver(caler);
    menu.addEventListener("close", () => {
      fin.abort();
      mesure.disconnect();
      menu.remove();
      if (!ancre.isConnected && document.activeElement === document.body) retrouver()?.focus({preventScroll: true});
    }, {once: true});
    menu.addEventListener("click", e => {
      if (e.target !== menu) return;
      const r = menu.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) menu.close();
    });
    window.addEventListener("resize", caler, {signal: fin.signal});
    parent.append(menu);
    ancre.focus({preventScroll: true});
    COMMUN.modale(menu);
    caler();
    mesure.observe(menu);
    return menu;
  }
  function choixHaut(place, changer, fermer, avecTitre = true) {
    const groupe = document.createElement("div");
    groupe.className = "ui-menu-choix";
    groupe.setAttribute("role", "group");
    groupe.setAttribute("aria-label", "Display at the top of projects");
    const titre = document.createElement("div");
    titre.textContent = "At the top of projects";
    const avis = document.createElement("div");
    avis.setAttribute("role", "status");
    const boutons = [["", "Automatic", "Auto"], ["epingle", "Always at the top", "Always"], ["bas", "Never at the top", "Never"]].map(([cle, nom, court]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ui-btn";
      b.textContent = court;
      b.title = nom;
      b.setAttribute("aria-label", nom);
      b.dataset.place = cle;
      b.addEventListener("click", async () => {
        if (b.getAttribute("aria-disabled") === "true") return;
        if (b.getAttribute("aria-pressed") === "true") return fermer();
        for (const choix of boutons) choix.setAttribute("aria-disabled", "true");
        avis.textContent = "Saving…";
        const r = await changer(cle);
        if (!groupe.closest("dialog[open]")) return;
        if (r?.ok) return fermer();
        for (const choix of boutons) choix.removeAttribute("aria-disabled");
        avis.textContent = r?.texte || "Setting unavailable. Try again.";
        b.focus({preventScroll: true});
      });
      return b;
    });
    const afficher = (cle, erreur = "") => {
      avis.textContent = erreur;
      for (const b of boutons) {
        b.setAttribute("aria-pressed", String(b.dataset.place === cle));
        b.disabled = cle == null;
      }
    };
    afficher(place, place == null ? "Loading setting…" : "");
    const options = document.createElement("div");
    options.className = "ui-segments";
    options.append(...boutons);
    groupe.append(...(avecTitre ? [titre] : []), options, avis);
    return {groupe, afficher};
  }
  async function lireAffichage(relais, id, choix) {
    try {
      const r = await window.CAP_BOUCLE.poster(relais, {action: "lire_boucle"}, AbortSignal.timeout(15000));
      const menu = choix.groupe.closest("dialog[open]");
      if (!menu) return;
      if (!r.ok || !r.boucle) throw Error();
      choix.afficher(r.boucle.projets?.[id]?.place || "");
      if (document.activeElement === menu) choix.groupe.querySelector("[aria-pressed=true]")?.focus({preventScroll: true});
    } catch {
      choix.afficher(null, "Setting unavailable. Reopen the menu to try again.");
    }
  }
  function menuAffichage(relais, ancre, parent, projet) {
    const toile = window.QG_TOILE;
    const monter = toile.affichageProjet;
    const fermer = () => menu.close();
    const choix = monter ? monter(projet.id, fermer) : choixHaut(null, async place => {
      if (toile.placerProjet) return toile.placerProjet(projet.id, place);
      try {
        const r = await window.CAP_BOUCLE.poster(relais, {action: "boucle_placer", projet: projet.id, place}, AbortSignal.timeout(15000));
        if (r.boucle) window.BRIQUES.ecrire(COPIES[1], {lu: r.boucle});
        return {ok: r.ok, texte: r.erreur};
      } catch {
        return null;
      }
    }, fermer);
    const menu = menuDepuis(ancre, parent, projet.nom, choix.groupe);
    if (!monter) lireAffichage(relais, projet.id, choix);
    return menu;
  }
  window.QG_TOILE = { lier, catalogue, menuAffichage };
  function lier({ noeud: h, nomProjet, logoAgent, nomModele, lanceur, ouvrier, signal: parent, RELAIS, arbre, temps, flux, age, sousAgents, detailAgent, espace, replier, nav, boucle, point, ouvrirCarte, ouvrirChat, ouvrirCalcul, prochainGeste }) {
    const params = new URLSearchParams(location.search),
      fin = new AbortController(),
      { signal } = fin;
    const btn = (nom, action, classe = "", attrs = {}, suite = "") =>
      h("button", { type: "button", class: "ui-btn " + classe, click: action, ...attrs }, nom, suite);
    const ico = (nom, code, action, libelle) =>
      btn(
        dessin(code),
        action,
        libelle ? "icone calme ico-nom" : "icone calme",
        { "aria-label": nom, title: nom },
        libelle ? h("span", {}, libelle) : "",
      );
    const lien = (nom, url) => h("a", { href: url, class: "ui-btn" }, nom);
    const barre = h("div", { class: "arbre-barre", role: "group", "aria-label": "Canvas actions" }),
      corps = h("div", { class: "arbre-corps" }),
      fiche = h("div", { class: "fiche", hidden: "", role: "region", "aria-label": "Details" }),
      cadre = h("section", { class: "trajet", "aria-label": "Project canvas" }, corps, fiche);
    // Les cartes sont posées d’après la hauteur de leur texte : s’il change après coup (police arrivée, grossissement du téléphone), on repose.
    const textes = new ResizeObserver(vus => {
      if (!vus.some(({ target: t }) => t.isConnected && t.offsetHeight && t.offsetHeight !== t.posee)) return;
      signature = null;
      actualiserAtlas();
    });
    signal.addEventListener("abort", () => textes.disconnect());
    const compact = matchMedia("(max-width: 640px)");
    const menu = h("div", { class: "ui-options ui-actions-menu", id: "arbre-options", popover: "auto", role: "group", "aria-label": "Canvas actions" });
    const plusActions = ico("More canvas actions", "actions");
    plusActions.setAttribute("popovertarget", menu.id);
    menu.addEventListener("beforetoggle", e => {
      if (e.newState !== "open") return;
      const haut = plusActions.getBoundingClientRect().bottom;
      menu.style.top = haut + "px";
      menu.style.maxHeight = `calc(100dvh - ${haut}px - var(--f13))`;
    });
    menu.addEventListener("click", e => {
      if (e.target.closest("button")) menu.hidePopover();
    }, { capture: true });
    nav.after(barre);
    espace.prepend(cadre);
    window.QG_FENETRES?.monter("activite", cadre);

    const ouvrirTelephone = () => {
      if (dialogue.open) dialogue.close();

    };
    const prendre = nom => {
      const valeur = params.get(nom), url = new URL(location.href);
      if (!valeur) return "";
      params.delete(nom);
      url.searchParams.delete(nom);
      COMMUN.remplacer(url);
      return valeur;
    };
    let tacheVoulue = prendre("tache");
    const saisie = () => cadre.querySelector("input:focus");
    let d,
      points,
      index,
      rep,
      branche = "",
      tout = false,
      portefeuille = !params.has("carte") || params.get("carte") === "projets",
      selection,
      lecture = false,
      erreur = false,
      echecs = 0,
      sequence = 0,
      avantFocus,
      filtre = "",
      origine = "",
      ancienneVue = "",
      scroll = 0;
    const val = (p) => (erreur && p.kanban ? "inconnu" : p.etat);
    const nomEtat = (p) => etats[val(p)] || "Needs verification";
    const actif = (p) => !p.retrait && p.etat !== "ecarte";
    const fait = (p) => ["acte", "valide", "termine"].includes(val(p));
    const maintenant = (p) =>
      !fait(p) &&
      (p.id === d.goulot ||
        (p.kanban && !["faire", "file"].includes(val(p))) ||
        (p.horizon === "Court" && val(p) === "vj"));
    const etape = (p) => (!actif(p) ? 4 : fait(p) ? 0 : maintenant(p) ? 1 : p.kanban ? 2 : 3);
    const date = (t) =>
      t
        ? new Date(t * 1000).toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric",
            timeZone: "Asia/Bangkok",
          })
        : "Date needs verification";
    const quand = new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
    const txt = (t, c = "") => h("span", { class: c }, t);
    const sous = (t) => h("small", {}, t);
    const lib = (p) => p.code + " · " + p.titre;
    const ordre = (p) =>
      p.id === d.goulot ? -1 : ["Indispensable", "Important", "Plus tard"].indexOf(p.importance);
    const groupe = (k) => valeurs(points).filter((p) => p.pole === k);
    const aspect = (k) => rep.aspects[k][1];
    const zones = ["Done", "Now", "Next · scheduled in Kanban", "Next · planned", "On hold"];
    const titreEtat = (p) =>
      p.retrait ||
      (!actif(p)
        ? "Dismissed option"
        : val(p) === "termine"
          ? "Done in Kanban · evidence to verify"
          : p.retenu
            ? "Selected option"
            : p.option && !p.retenu
              ? "Depends on the choice"
              : nomEtat(p));
    const bilan = (p) => (p.kanban && fait(p) ? date(p.kanban.date) + " · " + titreEtat(p) : titreEtat(p));
    const vers = (p) => btn(lib(p), () => ouvrirPoint(p.id));
    function quitterFiche() {
      ++tour;
      edition = false;
      fiche.hidden = true; COMMUN.retirer(fiche);
      fiche.replaceChildren();
      barre.inert = corps.inert = false;
      cadre.querySelector(".carte-bas")?.removeAttribute("inert");
      if (avantFocus?.isConnected) avantFocus.focus({ preventScroll: true });
    }
    function panneau(titre, rubrique, ...contenu) {
      tour++;
      dialogue.close();
      if (fiche.hidden) avantFocus = document.activeElement;
      const retour = ico("Close details", "fermer", quitterFiche);
      fiche.classList.remove("fiche-point");
      fiche.replaceChildren(
        h("div", {}, sous(rubrique), retour),
        h("h2", {}, titre),
        ...contenu.filter(Boolean),
      );
      barre.inert = corps.inert = true;
      cadre.querySelector(".carte-bas")?.setAttribute("inert", "");
      fiche.hidden = false; COMMUN.couche(fiche, () => fiche.isConnected && !fiche.hidden, quitterFiche);
      fiche.scrollTop = 0;
      retour.focus({ preventScroll: true });
    }
    for (const zone of [cadre, barre]) zone.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || recherche || menu.matches(":popover-open")) return;
      if (!fiche.hidden) {
        e.preventDefault();
        quitterFiche();
      } else if (dossierOuvert && !dialogue.open) {
        e.preventDefault();
        fermerDossier();
      } else if (branche || tout) {
        e.preventDefault();
        ensemble();
      }
    });
    function ensemble(k = "", ouvrir = false) {
      quitterFiche();
      deplies.clear();
      cible = k ? "mil-" + k : "";
      if (cible) deplies.add(cible);
      branche = k;
      tout = ouvrir;
      filtre = "";
      portefeuille = false;
      afficher();
      corps.scrollTop = 0;
    }
    function projets() {
      quitterFiche();
      if (location.pathname === "/activite") COMMUN.remplacer("/activite");
      portefeuille = true;
      position = null;
      tout = false;
      branche = "";
      filtre = "";
      if (!index || erreur) return relire(true);
      afficher();
      corps.scrollTop = scroll;
    }
    let recherche;
    function chercher() {
      if (recherche) return;
      const champ = h("input", {
          type: "search",
          placeholder: "Card code or title",
          "aria-label": "Code or title",
          autocomplete: "off",
          enterkeyhint: "search",
        }),
        liste = h("div", { class: "ui-trouvailles" }),
        compteur = h("div", { class: "rb-cr-t", role: "status" }),
        fermer = () => boite.close(),
        croix = ico("Close search", "fermer", fermer),
        loupe = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": true }, svg("path", { d: icones.chercher })),
        boite = h("dialog", { class: "rb-fiche ui-recherche", "aria-labelledby": "titre-recherche-carte" },
          h("div", { class: "rb-fiche-fond", click: fermer }),
          h("section", { class: "rb-fiche-boite" },
            croix,
            h("div", { class: "rb-fiche-tete" }, d.nom),
            h("h2", { class: "rb-fiche-nom", id: "titre-recherche-carte" }, "Find a card"),
            h("div", { class: "rb-recherche" }, loupe, champ),
            compteur, liste,
          ),
        );
      croix.classList.add("rb-fermer");
      const cartes = valeurs(points),
        acces = cartes.filter((p) => actif(p) && !fait(p)).sort((a, b) => ordre(a) - ordre(b));
      function choisir(p) {
        fermer();
        ouvrirPoint(p.id);
      }
      function filtrer() {
        const q = texte(champ.value).trim(),
          code = q.match(/[a-z]+|[0-9]+/g)?.join(" "),
          exact = (p) => texte(p.code) === q || !!rep.dictee[p.code]?.includes(code),
          trouves = q
            ? cartes.filter((p) => exact(p) || texte(lib(p)).includes(q)).sort((a, b) => Number(exact(b)) - Number(exact(a)))
            : (acces.length ? acces : cartes).slice(0, 4);
        compteur.textContent = !trouves.length ? (q ? "No matching cards. Try another code or title." : "This project has no cards yet.")
          : q ? trouves.length + (trouves.length === 1 ? " result" : " results") : "Quick access";
        liste.replaceChildren(...trouves.map((p) =>
          h("button", { type: "button", class: "rb-cr-l", click: () => choisir(p) },
            h("b", {}, p.code), txt(p.titre),
            svg("svg", { viewBox: "0 0 24 24", "aria-hidden": true }, svg("path", { d: icones.apres })),
          ),
        ));
        liste.scrollTop = 0;
      }
      champ.addEventListener("input", filtrer);
      champ.addEventListener("keydown", (e) => {
        if (e.isComposing || !champ.value.trim()) return;
        if (!["Enter", "ArrowDown"].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Enter") liste.firstElementChild?.click();
        else liste.firstElementChild?.focus();
      });
      // Sur Android, le clavier peut réduire la zone visible sans redimensionner la page.
      const vue = window.visualViewport;
      function caler() {
        if (!vue) return;
        boite.style.top = vue.offsetTop + "px";
        boite.style.height = vue.height + "px";
      }
      boite.addEventListener("close", () => {
        vue?.removeEventListener("resize", caler);
        vue?.removeEventListener("scroll", caler);
        window.MOUVEMENT.partir(boite);
        recherche = null;
      }, { once: true });
      vue?.addEventListener("resize", caler);
      vue?.addEventListener("scroll", caler);
      recherche = boite;
      cadre.append(boite);
      filtrer();
      caler();
      champ.autofocus = true;
      COMMUN.modale(boite);
    }
    // Géométrie en coordonnées projet. Mesurer les vrais libellés avant de répartir les sous-arbres.
    const palettes = [
      "var(--cyan)",
      "var(--or)",
      "var(--lavande)",
      "var(--rose)",
      "var(--azur)",
      "var(--sable)",
      "var(--menthe)",
      "var(--corail)",
      "var(--mauve)",
      "var(--viol)",
      "var(--refuseless)",
      "var(--openrouter)",
    ];
    const dessins = [
      window.QG_ICONES.usage,
      window.QG_ICONES.cube,
      window.QG_ICONES.bouclier,
      window.QG_ICONES.crayon,
      window.QG_ICONES.code,
      window.QG_ICONES.document,
      window.QG_ICONES.calendrier,
      window.QG_ICONES.envoyerAvion,
      window.QG_ICONES.annonce,
      window.QG_ICONES.casque,
      window.QG_ICONES.vague,
      window.QG_ICONES.arbre,
    ];
    const deplies = new Set(),
      demande = params.get("carte");
    let projet = demande && !["pilote", "projets"].includes(demande) ? demande : undefined;
    let passe = false,
      cible = "",
      annulerPlan = () => {};
    // Fil du Chat pour la tâche : [adresse, état], absent si aucun agent n’y a été envoyé.
    const filT3 = (p) => rep.fils?.[p.id];
    const enT3 = (p) => ["lancement", "actif"].includes(filT3(p)?.[1]);
    const libreT3 = (p) => !filT3(p) || filT3(p)[1] === "arrete";
    const aToi = (p) => !fait(p) && (p.etat === "vj" || filT3(p)?.[1] === "termine");
    const statut = (p) =>
      fait(p)
        ? "Done"
        : p.etat === "vj" ||
            filT3(p) ||
            p.etat === "actif" ||
            (p.kanban && !p.kanban.planifie && ["bloque", "revue", "incertain"].includes(p.etat))
          ? "Now"
          : p.kanban
            ? "Scheduled"
            : "Planned";
    function dessiner() {
      const mobile = corps.clientWidth < 740,
        racine = { id: "", enfants: [] },
        arbre = new Map(),
        parents = new Map();
      const monde = h("div", { class: "carte-monde" }),
        traits = svg("svg", { "aria-hidden": "true", width: 1, height: 1 });
      monde.append(traits);
      corps.replaceChildren(monde);
      const accents = {};
      cles(rep.aspects).forEach((k, i) => (accents[k] = i));
      const estPole = (p) => p.id === "mil-" + p.pole;
      const idCEO = d.ceo?.travail?.id;
      for (const dec of cles(d.decisions))
        for (const [id, o] of couples(d.decisions[dec].options)) {
          parents.set(id, dec);
          o.chemin?.forEach((v, i) => {
            if (i) parents.set(v, o.chemin[i - 1]);
          });
        }
      // Catégories écrites dans strategie_rangement.txt : elles rangent les tâches sans en être.
      const rangs = (rep.rangement || []).map(([titre, dessus, codes], rang) => {
        const id = "rang-" + rang;
        for (const code of codes.split(" ")) parents.set(code, id);
        parents.set(id, typeof dessus === "number" ? "rang-" + dessus : "mil-" + dessus);
        return { id, rang, p: { id, titre }, enfants: [] };
      });
      for (const n of rangs) {
        let i = n.id;
        while (i.startsWith("rang-")) i = parents.get(i);
        n.p.pole = i.slice(4);
        arbre.set(n.id, n);
      }
      for (const p of valeurs(points)) {
        const pole = estPole(p),
          parent = p.direction || parents.get(p.code) || p.rattache || parents.get(p.id) || "mil-" + p.pole;
        parents.set(p.id, pole ? "" : parent);
        if (!actif(p) && p.option !== p.id) continue;
        arbre.set(p.id, { id: p.id, p, pole, enfants: [], cache: !pole && fait(p) && !passe && p.id !== idCEO });
      }
      // Raccrocher le futur au premier ancêtre visible, sans modifier les identités.
      for (const n of arbre.values()) {
        if (n.cache) continue;
        let i = parents.get(n.id);
        const vus = new Set([n.id]);
        while (i && !vus.has(i) && (!arbre.has(i) || arbre.get(i).cache)) {
          vus.add(i);
          i = parents.get(i);
        }
        n.parent = (!vus.has(i) && arbre.get(i)) || racine;
        n.parent.enfants.push(n);
      }
      // Une sous-catégorie suit toujours sa catégorie : à rebours, les vides tombent en une passe.
      for (const n of rangs.reverse()) if (!n.enfants.length) {
        arbre.delete(n.id);
        n.parent.enfants.splice(n.parent.enfants.indexOf(n), 1);
      }
      const taches = (n) => [...(n.rang == null ? [n.p] : []), ...n.enfants.flatMap(taches)];
      // Le chemin vers la tâche du CEO reste ouvert, même branche fermée ; au téléphone, la vue d’ensemble marque sa branche.
      const route = new Set(),
        marquer = (b) => {
          b.classList.add("ceo", ...(d.ceo.confirme ? ["ceo-vit"] : []));
          b.append(h("span", { class: "carte-lecteur" }, d.ceo.confirme ? " · The CEO is working here" : " · CEO task, activity unconfirmed"));
        };
      if (cible || corps.clientWidth >= 740) for (let n = arbre.get(idCEO); n && n !== racine; n = n.parent) route.add(n);
      // Une catégorie ne pulse que pour un travail attesté : processus de l’agent retrouvé, ou cycle du CEO confirmé.
      const vivants = new Set(valeurs(points).filter((p) => val(p) === "actif" || enT3(p)).map((p) => p.pole));
      if (d.ceo?.confirme && points[idCEO]) vivants.add(points[idCEO].pole);
      const prochain = (n) => n.rang != null ? n.rang - rangs.length - 1 :
        ["Now", "Scheduled", "Planned", "Done"].indexOf(statut(n.p)) * 10 + ordre(n.p);
      const ordrePoles = [
        "produit",
        "design",
        "tech",
        "marketing",
        "dist",
        "contenu",
        "eco",
        "mesure",
        "marche",
        "legal",
        "aide",
        "orga",
      ];
      racine.enfants.sort((a, b) => ordrePoles.indexOf(a.p.pole) - ordrePoles.indexOf(b.p.pole));
      const presents = [],
        sel = arbre.get(cible);
      if (!sel || sel.cache) cible = "";
      const chemin = [];
      if (cible) for (let n = sel.parent; n && n !== racine; n = n.parent) {
        chemin.unshift(n);
        deplies.add(n.id);
      }
      const couleurs = (k) => palettes[accents[k]];
      const materiel = (p) => actif(p) && !estPole(p) && (!p.option || p.retenu || !p.retrait);
      const compte = (liste) => {
        const ps = liste.filter(materiel),
          f = ps.filter(fait).length;
        return [ps.length - f, f, Math.round((f * 100) / (ps.length || 1)) + "%"];
      };
      const [reste, , taux] = compte(valeurs(points));
      const depart = btn(h("strong", {}, d.nom), () => ensemble(), "carte-centre");
      if (rep.prototype) depart.prepend(h("img", { src: "data:image/webp;base64," + rep.prototype, alt: "" }));
      if (projet) depart.append(txt(points.but.titre, "carte-but"));
      depart.append(txt(reste + " to do"), h("span", { class: "avance" }));
      depart.style.setProperty("--progres", taux);
      racine.b = depart;
      monde.append(depart);
      presents.push(racine);
      const visibles = (n) => n.liste || [];
      function choisir(n) {
        const refermer = cible === n.id && deplies.has(n.id);
        deplies.clear(); // une seule branche ouverte ; dessiner() rouvre les ancêtres
        if (!refermer) deplies.add(n.id);
        branche = n.p.pole;
        cible = n.id;
        afficher();
      }
      function creer(n, g, prof) {
        const p = n.p,
          k = p.pole;
        n.g = g;
        n.prof = prof;
        n.enfants.sort((a, b) => prochain(a) - prochain(b));
        const ouvert = tout || deplies.has(n.id);
        n.liste = ouvert ? n.enfants : n.enfants.filter((m) => route.has(m));
        const b = (n.b = btn(
          p.code ? txt(p.code, "carte-code") : "",
          (e) => {
            choisir(n);
            if (e.detail === 0) corps.querySelector(`[data-ref="${CSS.escape(n.id)}"]`)?.focus();
          },
          "carte-noeud " + (n.pole ? "carte-pole" : n.rang != null ? "carte-point carte-rang" : "carte-point"),
          { "data-ref": p.id, "aria-pressed": String(cible === n.id) },
        ));
        if (n.enfants.length) b.setAttribute("aria-expanded", String(n.liste.length > 0));
        b.style.setProperty("--ton", couleurs(k));
        if (cible && sel?.p.pole !== k && !tout && !route.has(n)) b.classList.add("attenue");
        if (!actif(p)) b.classList.add("abandon");
        if (p.retenu) b.classList.add("retenu");
        if (n.pole) {
          const ps = groupe(k),
            [nombre, , av] = compte(ps);
          b.dataset.aspect = k;
          b.style.setProperty("--progres", av);
          b.prepend(
            svg(
              "svg",
              {
                width: 21,
                height: 21,
                viewBox: "0 0 24 24",
                fill: "none",
                stroke: "currentColor",
                "stroke-width": "var(--icone-trait)",
                "stroke-linejoin": "round",
                "aria-hidden": true,
              },
              svg("path", { d: dessins[accents[k]] }),
            ),
          );
          b.append(txt({ legal: "Law", tech: "Technical" }[k] || aspect(k)), txt(String(nombre), "anneau"));
          if (ps.some((q) => actif(q) && aToi(q))) b.classList.add("attente");
          else if (ps.some((q) => actif(q) && statut(q) === "Now")) b.classList.add("actuel");
          else if (ps.some((q) => actif(q) && q.kanban && statut(q) === "Scheduled")) b.classList.add("planifie");
          if (points[idCEO]?.pole === k && !n.liste.length) marquer(b);
          if (vivants.has(k)) {
            b.classList.add("vit");
            b.append(h("span", { class: "carte-lecteur" }, " · An agent is working in this category"));
          }
        } else if (n.rang != null) {
          const ps = taches(n).filter(actif), reste = ps.filter((q) => !fait(q)).length;
          b.append(txt(p.titre), h("span", { class: "carte-nombre" }, String(reste), txt(" to do", "carte-lecteur")));
          if (!n.liste.length) {
            if (ps.some(aToi)) b.classList.add("attente");
            else if (ps.some((q) => statut(q) === "Now")) b.classList.add("actuel");
            if (ps.some((q) => q.id === idCEO)) marquer(b);
          }
        } else {
          const etat = statut(p);
          b.dataset.etat = etat;
          b.prepend(txt("", "pastille"));
          b.append(txt(p.titre));
          b.append(h("span", { class: "carte-lecteur" }, " · " + etat + (aToi(p) ? " · Your turn" : "")));
          if (aToi(p)) b.classList.add("attente");
          if (p.id === idCEO) marquer(b);
          const replies = n.enfants.length - n.liste.length;
          if (replies) b.append(txt("+" + replies, "carte-code"));
        }
        if (p.orientation) b.append(txt("↳", "carte-code"));
        monde.append(b);
        if (cible === n.id && n.rang == null) {
          n.actions = ico("Card actions", "actions", () => ouvrirPoint(p.id));
          n.actions.classList.add("carte-actions");
          monde.append(n.actions);
        }
        presents.push(n);
        n.liste.forEach((m) => creer(m, g, prof + 1));
      }
      racine.enfants.forEach((n, i) => creer(n, !mobile && i >= Math.ceil(racine.enfants.length / 2), 1));
      for (const n of presents) {
        n.w = n.b.offsetWidth;
        n.h = n.b.offsetHeight;
      }
      const taille = (ns) => ns.reduce((a, n) => a + n.hauteur, 0);
      function calcul(n) {
        visibles(n).forEach(calcul);
        n.hauteur = Math.max(n.h + (n.pole ? (mobile ? 9 : 24) : 12), taille(visibles(n)));
      }
      racine.enfants.forEach(calcul);
      racine.x = -racine.w / 2;
      racine.y = -racine.h / 2;
      function placer(ns, y) {
        for (const n of ns) {
          const a = n.parent,
            espace = n.pole ? (mobile ? 34 : tout ? 74 : 124) : mobile ? 18 : 40;
          n.x = n.g ? a.x - espace - n.w : a.x + a.w + espace;
          n.y = y + (n.hauteur - n.h) / 2;
          const x = a.x + (n.g ? 1 : a.w - 1),
            v = a.y + a.h / 2,
            u = n.x + (n.g ? n.w - 1 : 1),
            w = n.y + n.h / 2,
            m = (x + u) / 2;
          traits.append(
            svg("path", {
              d: `M${x} ${v} C${m} ${v} ${m} ${w} ${u} ${w}`,
              stroke: couleurs(n.p.pole),
              fill: "none",
              "stroke-width": n.pole ? 8 : n.prof === 2 ? 4 : 2,
              opacity: n.b.classList.contains("attenue") ? 0.2 : !actif(n.p) ? 0.28 : 0.88,
            }),
          );
          placer(visibles(n), y + (n.hauteur - taille(visibles(n))) / 2);
          y += n.hauteur;
        }
      }
      for (const g of [true, false]) {
        const ns = racine.enfants.filter((n) => n.g === g);
        placer(ns, -taille(ns) / 2);
      }
      for (const n of presents) {
        n.b.style.translate = `${n.x}px ${n.y}px`;
        if (n.actions) {
          n.actions.style.translate = `${n.x + n.w - n.actions.offsetWidth}px ${n.y + (n.h - n.actions.offsetHeight) / 2}px`;
        }
      }
      if (cible) {
        const nom = (n) => (n.pole ? aspect(n.p.pole) : n.p.titre);
        const fil = h("nav", { class: "carte-chemin", "aria-label": "Path" },
          ...chemin.map((n) => btn(nom(n), () => choisir(n), "calme")), h("span", { "aria-current": "true" }, nom(sel)));
        corps.after(h("div", { class: "carte-bas" }, fil));
        fil.scrollLeft = fil.scrollWidth;
      }
      gestesCarte(monde, presents, false, (viser, centrer, W, H) => {
        if (cible && sel?.b) viser(mobile && sel.rang != null && visibles(sel).length ? visibles(sel) : [sel, ...visibles(sel)], mobile ? 0.83 : 0.85, 1.05);
        else if (tout) {
          const n = racine.enfants[0];
          viser(mobile ? [n, ...visibles(n)] : presents, 0.83, 0.9);
          if (!mobile) centrer(W / 2, H / 2);
        } else viser(presents, 0.35, mobile ? 1 : 1.18);
      });
    }
    function gestesCarte(monde, presents, atlas, initialiser, zones) {
      const W = corps.clientWidth,
        H = corps.clientHeight;
      let X = 0,
        Y = 0,
        Z = 1;
      const recadrer = (x, y, z) => { Z = z; centrer(x, y); };
      function vue() {
        if (atlas) position = [X, Y, Z];
        COMMUN.deplacer(monde, X, Y, Z);
        const plan = atlas ? "atlas" : "projet:" + projet;

        window.QG_FENETRES?.projeter(plan, X, Y, Z, recadrer);
      }
      // Deux doigts envoient deux évènements par image : une seule mise à jour suffit.
      let image;
      function suivreGeste() {
        if (atlas) position = [X, Y, Z];
        image ||= requestAnimationFrame(() => { image = 0; vue(); });
      }
      function viser(liste, min, max) {
        const a = Math.min(...liste.map((n) => n.x)),
          b = Math.max(...liste.map((n) => n.x + n.w)),
          v = Math.min(...liste.map((n) => n.y)),
          w = Math.max(...liste.map((n) => n.y + n.h)),
          haut = sousTete();
        Z = Math.min(max, Math.max(min, Math.min((W - 24) / (b - a), (H - haut - 22) / (w - v))));
        X = W / 2 - ((a + b) * Z) / 2;
        Y = (haut + H) / 2 - ((v + w) * Z) / 2;
        if ((w - v) * Z > H - haut) Y = haut + 12 - v * Z;
        if ((b - a) * Z > W) X = liste[0].g ? W - 10 - b * Z : 10 - a * Z;
        vue();
      }
      function centrer(x, y) { X = x; Y = y; vue(); }
      if (atlas) {
        naviguer = (y = 0) => { Z = 1; centrer(0, y); };
        if (position) { [X, Y, Z] = position; vue(); }
        else naviguer();
      } else initialiser(viser, centrer, W, H);
      const gestes = new AbortController(),
        opt = { signal: gestes.signal },
        doigts = new Map();
      let bord;
      function suivreBord(x, y) {
        cancelAnimationFrame(bord);
        const dy = y < sousTete() + 26 ? 6 : y > H - 86 ? -6 : 0;
        const dx = x < 18 ? 5 : x > W - 18 ? -5 : 0;
        if (dx || dy) bord = requestAnimationFrame(() => {
          if (!glisse) return;
          X += dx; Y += dy;
          vue();
          glisse.suivre((x-X)/Z, (y-Y)/Z);
          suivreBord(x, y);
        });
      }
      let source, glisse, maintien, long, poignee, mouvement = false, annule = false,
        origine,
        avant;
      const milieu = () => {
        const [a, b = a] = doigts.values(),
          r = corps.getBoundingClientRect();
        return [
          (a.clientX + b.clientX) / 2 - r.left,
          (a.clientY + b.clientY) / 2 - r.top,
          Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        ];
      };
      function zoom(x, y, z) {
        const t = Math.min(2.2, Math.max(0.25, z));
        X = x - ((x - X) * t) / Z;
        Y = y - ((y - Y) * t) / Z;
        Z = t;
      }
      corps.addEventListener(
        "pointerdown",
        (e) => {
          if (e.button !== 0 || e.target.closest("textarea, select")) return; // le doigt y place le curseur
          if (atlas) defilement = true;
          if (glisse) { glisse.finir(false); glisse = null; }
          clearTimeout(maintien);
          poignee = e.target.closest(".mp-taille");
          let item;
          if (atlas && !doigts.size) {
            item = presents.find(n => n.b.contains(e.target) && (n.carte
              ? poignee || !e.target.closest("button, a") || n.b.querySelector(".atlas-projet").contains(e.target)
              : n.cellule));
            const b = e.target.closest(".mp-dossier .projet-icone");
            const q = b && dossierOuvert?.membres.find(q => q.p.id === b.dataset.projet);
            if (q) item = {b, q, dansDossier:true};
          }
          source?.b.classList.remove("mp-prise");
          source = item && (triActif || e.pointerType === "mouse") ? item : null;
          long = annule = false;
          if (item && !poignee) maintien = setTimeout(() => {
            long = true;
            source = item;
            source.b.classList.add("mp-prise");
          }, 300);
          if (e.target.tagName !== "INPUT") e.target.setPointerCapture(e.pointerId);
          doigts.set(e.pointerId, e);
          mouvement = doigts.size > 1;
          origine = avant = milieu();
        },
        opt,
      );
      document.addEventListener("keydown", e => {
        if (e.key !== "Escape" || !glisse) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        glisse.finir(false);
        glisse = null;
        source?.b.classList.remove("mp-prise");
        annule = true;
      }, {...opt, capture:true});
      // Le canevas se déplace déjà au doigt. Si Chrome poursuit le défilement
      // par inertie, il absorbe le premier appui sur Accueil après un balayage.
      corps.addEventListener("touchmove", e => {
        if (mouvement && e.cancelable) e.preventDefault();
      }, {...opt, passive:false});
      corps.addEventListener(
        "pointermove",
        (e) => {
          if (!doigts.has(e.pointerId) || annule) return;
          doigts.set(e.pointerId, e);
          const [x, y, d] = milieu();
          if (Math.hypot(x - origine[0], y - origine[1]) > 6) mouvement = true;
          if (!mouvement) return;
          clearTimeout(maintien);
          if (source) {
            if (source.carte) {
              if (!glisse) {
                toile.modifier(true);
                const a = (origine[0]-X)/Z, b = (origine[1]-Y)/Z;
                glisse = poignee ? redimensionnerCarte(source, zones[0], a, b)
                  : glisserCarte(source, zones[0], monde, a, b);
              }
            } else if (source.dansDossier) {
              if (!glisse) {
                // Garder le doigt capturé quand le bouton d'origine disparaît avec le dossier.
                corps.setPointerCapture(e.pointerId);
                glisse = glisserVersAccueil(source.b, source.q, depotAccueil);
                fermerDossier();
              }
            } else {
              if (!triActif) {
                toile.modifier(true);
                if (!source.q.membres) choixIcones.add(source.q.p.id);
              }
              glisse ||= glisserIcone(source, zones[0], monde);
            }
            glisse.suivre((x-X)/Z, (y-Y)/Z);
            if (!poignee) suivreBord(x, y); // la toile qui défile sous la poignée agrandirait la carte sans fin
            return;
          }
          X += x - avant[0];
          Y += y - avant[1];
          if (d && avant[2]) zoom(x, y, (Z * d) / avant[2]);
          avant = [x, y, d];
          suivreGeste();
        },
        opt,
      );
      for (const event of ["pointerup", "pointercancel"])
        corps.addEventListener(
          event,
          (e) => {
            if (!doigts.delete(e.pointerId)) return;
            clearTimeout(maintien);
            const menu = event === "pointerup" && long && !mouvement && source;
            const depuisDossier = source?.dansDossier, depuisCarte = source?.carte;
            source?.b.classList.remove("mp-prise");
            source = null;
            if (annule) bloquerClicResiduel();
            if (glisse) {
              if (depuisDossier || depuisCarte) bloquerClicResiduel();
              glisse.finir(event === "pointerup" && (poignee || !(depuisDossier || depuisCarte) || depotDansAccueil(e, depotAccueil, depuisCarte)));
              glisse = null;
            }
            if (doigts.size) avant = milieu();
            else if (atlas) { defilement = false; requestAnimationFrame(actualiserAtlas); }
            if (menu) {
              if (menu.carte) menu.b.querySelector("[data-options-carte]").click();
              else optionsIcone(menu.b, menu.q);
              bloquerClicResiduel();
            }
          },
          opt,
        );
      corps.addEventListener(
        "click",
        (e) => {
          if (e.detail && (long || mouvement)) {
            e.preventDefault();
            e.stopImmediatePropagation();
          } else if (atlas && !e.target.closest(".mp-dossier, .mp-pile")) {
            fermerDossier();
          }
        },
        { ...opt, capture: true },
      );
      corps.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          if (glisse) return;
          if (e.ctrlKey || e.metaKey) {
            const r = corps.getBoundingClientRect();
            zoom(e.clientX - r.left, e.clientY - r.top, Z * Math.exp(-e.deltaY / 240));
          } else {
            X -= e.deltaX;
            Y -= e.deltaY;
          }
          vue();
        },
        { ...opt, passive: false },
      );
      monde.addEventListener(
        "focusin",
        (e) => {
          if (restaureFocusAtlas || !e.target.matches(":focus-visible")) return;
          const n = presents.find((m) => m.b.contains(e.target) || m.actions === e.target);
          if (!n) return;
          if (!atlas) return viser([n], 1, 1);
          const r = e.target.getBoundingClientRect(), c = corps.getBoundingClientRect();
          const x = r.left < c.left || r.right > c.right ? X + c.left + W / 2 - r.left - r.width / 2 : X;
          const y = r.top < c.top + sousTete() || r.bottom > c.bottom ? Y + c.top + H / 2 - r.top - r.height / 2 : Y;
          if (x !== X || y !== Y) centrer(x, y);
        },
        opt,
      );
      annulerPlan = () => {
        cancelAnimationFrame(bord);
        cancelAnimationFrame(image);
        clearTimeout(maintien);
        glisse?.finir(false);
        gestes.abort();
        defilement = false;
      };
    }
    // Même relevé et même fiche qu’En direct. Aucun rapprochement par titre.
    let signature, position, naviguer, depotAccueil, remplissageTiroir, defilement = false, restaureFocusAtlas = false;
    // Au téléphone, l’en-tête transparent passe devant la toile : carte-projet.css lui réserve sa hauteur.
    const sousTete = () => parseFloat(getComputedStyle(corps).paddingTop) || 0;
    const statutAtlas = h("small", { role: "status" });
    function catalogueProjets(suivi, hors = false, tiroir = false, ouvert = ouvertIci) {
      const catalogue = new Map(index.projets.map(p => [p.id, { p, jobs: [] }]));
      for (const q of suivi?.projets || []) {
        if (!q.actifs?.length) continue;
        const { id } = q;
        if (!catalogue.has(id) && !hors) continue;
        if (!catalogue.has(id)) catalogue.set(id, { p: q, jobs: [], hors: true });
        for (const c of q.actifs) catalogue.get(id).jobs.push(c);
      }
      // Un seul point d’entrée par projet. Garder le raccourci si la fiche manque.
      for (const p of sites()) {
        const projet = catalogue.get(projetDuSite.get(p.site) || p.site);
        const native = p.ouvrir && siteDuProjet[projet?.p.id] === p.destination;
        if (projet && !projet.hors && (p.href || native) && !p.empreinte) {
          (projet.sites ||= []).push(p);
          if (!native && !tiroir && tri["cache:" + p.id] !== false) continue;
          catalogue.set(p.id, {p, jobs: [], projet});
        } else {
          catalogue.set(p.id, {p, jobs: []});
        }
      }
      for (const [id, q] of catalogue) {
        if (tiroir || toujoursEnHaut(q) || ouvert === id || q.jobs.some(c => c.id === tacheIci)) continue;
        if ((masqueEntree(q) && !q.jobs.length) || (archive(q.p) && !filtre)) catalogue.delete(id);
      }
      // La fiche enfant conserve son historique et reste accessible par lien direct.
      const liens = new Map(rattachements);
      for (const {p} of catalogue.values()) if (p.parent) liens.set(p.id, p.parent);
      for (const {p} of catalogue.values()) {
        if (p.groupe && p.groupe !== p.id && configGroupes.groupes?.[p.groupe] && !configGroupes.groupes[p.groupe].dossier) {
          liens.set(p.id, p.groupe);
        }
      }
      const associes = new Map(catalogue);
      const profondeur = id => {
        const vus = new Set();
        while (liens.has(id) && !vus.has(id)) {
          vus.add(id);
          id = liens.get(id);
        }
        return vus.size;
      };
      for (const [id, parent] of [...liens].sort(([a], [b]) => profondeur(b) - profondeur(a))) {
        const enfant = associes.get(id), groupe = associes.get(parent);
        if (!enfant || enfant.hors || !groupe || groupe.hors) continue;
        (groupe.enfants ||= []).push(enfant.p);
        // Une décision urgente doit rester visible sans ouvrir la fiche parente.
        if (ouvert === id || (filtre && enfant.p.parent) || (!tiroir && (toujoursEnHaut(enfant) || aWidget(enfant))) || tri["cache:" + id] === false || (tiroir && (masque(enfant.p) || archive(enfant.p))) ||
            (filtre && archives.has(id)) || besoinDe(id) || prochainGeste(id)?.question) continue;
        groupe.jobs.push(...enfant.jobs);
        catalogue.delete(id);
      }
      return catalogue;
    }
    // Le temps affiché change au battement, seuls les départs entrent dans la signature.
    const cleTache = c => [c.id, c.topic, c.ouvrir_topic, c.conversation, c.titre, c.agent, c.lance, c.travaille, c.doute, c.debut, c.modele, c.sous_agents?.map(s => [s.titre, s.debut, s.modele])];
    // Rangée sous son projet, la tâche ne répète pas son nom :
    function sansProjet(titre, p) {
      titre ||= "";
      const noms = [court(p), p.nom, ...(p.alias || [])].map(texte);
      const reste = titre.replace(/^([^:]+?)\s*:\s+/, (debut, nom) => noms.includes(texte(nom)) ? "" : debut)
        .split(" · ").filter(m => !noms.includes(texte(m))).join(" · ") || titre;
      return reste === titre ? titre : reste.charAt(0).toLocaleUpperCase("en") + reste.slice(1);
    }
    function tache(c, p) {
      const chat = c.topic === "QG Chat" || c.topic === "Chat du QG";
      const nom = h("span", {class: chat ? "atlas-intitule atlas-intitule-chat" : "atlas-intitule"},
        chat ? logoAgent(c.travaille || c.agent) : null, txt(chat ? c.titre : sansProjet(c.titre, p), "atlas-quoi"), c.doute ? null : age(c.debut));
      const ouvert = tacheIci === c.id;
      const b = btn(nom, () => basculerTache(c.id), "carte-noeud carte-point atlas-tache", { "data-travail": c.id, "aria-expanded": String(ouvert) });
      if (chat && c.doute) b.append(txt(c.doute, "atlas-type"));
      if (!chat) b.prepend(h("span", { class: "atlas-tete" }, h("span", { class: "atlas-type" }, c.doute ? null : txt("In progress ", "carte-lecteur"), c.doute ? c.doute + " · " : null, ...lanceur(c) ? [txt("Started by ", "carte-lecteur"), lanceur(c), h("span", { "aria-hidden": "true" }, " →")] : []),
        h("span", { class: "atlas-qui" }, logoAgent(c.travaille || c.agent, c.modele), txt([ouvrier(c), c.modele && nomModele(c.modele)].filter(Boolean).join(" · ")))));
      const n = c.sous_agents?.length;
      if (n) b.append(ouvert ? sousAgents(c, true) : txt(n + (n > 1 ? " subagents" : " subagent"), "atlas-type"));
      return ouvert ? h("div", { class: "rameau-ouvert", "data-tache": "" }, b, detailAgent(c, () =>
        (corps.querySelector(`[data-travail="${CSS.escape(c.id)}"]`) || barre.querySelector("input"))?.focus({ preventScroll: true }))) : b;
    }
    // Plusieurs agents sur un projet : une seule carte les résume. L’ouvrir montre une carte par agent, elle reste en tête pour replier.
    function agents(q) {
      const ouvert = agentsIci === q.p.id, n = q.jobs.filter(c => !c.doute).length, flous = q.jobs.length - n;
      const compte = [n && n + (n > 1 ? " agents working" : " agent working"), flous && flous + " to confirm"].filter(Boolean).join(" · ");
      const montres = ouvert ? [] : q.jobs.slice(0, q.jobs.length > 4 ? 3 : 4), reste = q.jobs.length - montres.length;
      const b = btn("", () => basculerAgents(q), "carte-noeud carte-point atlas-tache", { "data-agents": q.p.id, "aria-expanded": String(ouvert) });
      b.replaceChildren(h("span", { class: "atlas-tete" }, h("span", { class: "atlas-type" }, compte)),
        ...montres.map(c => {
          const chat = c.topic === "QG Chat" || c.topic === "Chat du QG";
          return h("span", { class: "atlas-agent" }, !chat && lanceur(c) ? txt(lanceur(c) + " →", "atlas-type") : null,
            logoAgent(c.travaille || c.agent, chat ? null : c.modele), txt(chat ? c.titre : sansProjet(c.titre, q.p), "atlas-quoi"),
            c.doute ? txt("to confirm", "cap-age") : age(c.debut));
        }),
        ...!ouvert && reste ? [txt("and " + reste + " others", "atlas-type")] : []);
      return b;
    }
    // Les raccourcis ne sont pas des projets Kanban. Seule la présentation est commune.
    const toile = window.QG_TOILE, cleTri = "qg.canevas.v1";
    const cleModifs = cleTri + ".modifs";
    let tri = {}, modifs = {}, triActif = false;
    const choixIcones = new Set();
    try { tri = JSON.parse(localStorage.getItem(cleTri)) || {}; } catch {}
    try { modifs = JSON.parse(localStorage.getItem(cleModifs)) || {}; } catch {}
    appliquerModifs(tri, modifs);
    const avaitTri = Object.keys(tri).length > 0;
    // Les dossiers initiaux restent modifiables avec les gestes habituels.
    if (!tri.dossiersMusiqueWeb) {
      tri.dossiersMusiqueWeb = {};
      for (const [groupe, {nom, projets: membres}] of groupesDossiers) {
        const id = idDossier(groupe);
        tri["nom:" + id] = nom;
        for (const membre of membres) {
          const dossier = tri["dossier:" + membre], place = tri["place:" + membre];
          if (dossier || place) tri.dossiersMusiqueWeb[membre] = {id, dossier, place};
          tri["dossier:" + membre] = id;
          tri["place:" + membre] = categories.get(membre);
        }
      }
    }
    // Les anciennes cases étaient des couples colonne/rangée propres à l'écran.
    // Un rang se replie dans la grille de chaque appareil en gardant l'ordre et les trous.
    const anciennesCases = Object.keys(tri).filter(k => k.startsWith("grille:") && !k.startsWith("grille:widget:") && Array.isArray(tri[k]));
    const sites = () => toile.sites || [];
    const nomsTri = () => [...new Set([...sites().map(p => p.groupe), ...familles.map(f => f[0]), "Autres projets", ...(tri.categories || [])])];
    const titresCategories = {
      "Autres projets": "Other projects", Marques: "Brands", "Vie personnelle": "Personal life",
      Système: "System", "Musique et audio": "Music and audio", "Finance et crypto": "Finance and crypto",
      "Création et contenu": "Design and content",
    };
    const titreDe = n => tri["nom:" + n] || (Object.hasOwn(titresCategories, n) ? titresCategories[n] : n);
    const rubrique = p => tri["place:" + p.id] || (p.site && p.groupe) || categories.get(p.id) || "Autres projets";
    const grand = p => tri["grand:" + p.id] ?? tri.grand;
    const masque = p => tri["cache:" + p.id] ?? tri["masquer:" + rubrique(p)];
    const appliCommune = (p, projet) => p.site && projet &&
      ((p.destination && siteDuProjet[projet.id] === p.destination) || texte(court(p)) === texte(court(projet)));
    const masqueEntree = ({p, projet}) => masque(p) ||
      (!p.ouvrir && tri["cache:" + p.id] !== false && appliCommune(p, projet?.p) && masque(projet.p));
    const archive = p => (p.archive || archives.has(p.id)) && tri["cache:" + p.id] !== false;
    const favori = p => tri["pin:" + p.id] ?? false;
    const dialogue = h("dialog", {class: "mp-tri", "aria-labelledby": "mp-titre"});
    const heure = h("time"), jour = h("span");
    function majHorloge() {
      const date = new Date();
      const valeur = date.toLocaleTimeString("en-GB", {hour:"2-digit", minute:"2-digit"});
      if (heure.textContent === valeur) return;
      heure.textContent = valeur;
      jour.textContent = date.toLocaleDateString("en-GB", {weekday:"long", day:"numeric", month:"long"});
    }
    majHorloge();
    const minute = setInterval(majHorloge, 1000);
    signal.addEventListener("abort", () => clearInterval(minute));
    cadre.append(dialogue);
    // Au relâchement d'un appui long, Android peut envoyer le clic au menu qui vient de s'ouvrir.
    let appuiDansMenu = false, annulerGlisseTiroir;
    dialogue.onpointerdown = () => { appuiDansMenu = true; };
    dialogue.addEventListener("click", e => {
      if (e.detail && !appuiDansMenu) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);
    dialogue.onclick = e => {
      if (e.target !== dialogue) return;
      const r = dialogue.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialogue.close();
    };
    const option = (code, texte, agir) => btn(dessin(code), agir, "calme", {}, h("span", {}, texte));
    const dossierDe = p => {
      const cle = "dossier:" + p.id;
      if (Object.hasOwn(tri, cle)) return tri[cle];
      if (tri["place:" + p.id]) return null;
      if (groupesDossiers.some(([g]) => g === p.groupe)) return idDossier(p.groupe);
      const famille = p.site ? p.groupe : categories.get(p.id);
      return famille && "auto:" + famille;
    };
    const nomDossier = id => tri["nom:" + id] || (id.startsWith("auto:") ? titreDe(id.slice(5)) : "Folder");
    // Les anciennes coordonnées étaient relatives à chaque rubrique.
    const caseDe = p => tri["grille:" + p.id];
    if (!tri.grilleUnique) {
      for (const id of tri.categories || []) {
        tri["nom:pile:" + id] = titreDe(id);
        for (const k of Object.keys(tri)) if (k.startsWith("place:") && tri[k] === id && !tri["dossier:" + k.slice(6)])
          tri["dossier:" + k.slice(6)] = "pile:" + id;
      }
      tri.grilleUnique = true;
    }
    let triSauve = JSON.stringify(tri), initial = avaitTri ? JSON.parse(triSauve) : null;
    let synchroEnCours = false, partageConnu = false;
    function copierTri() {
      triSauve = JSON.stringify(tri);
      try {
        localStorage.setItem(cleModifs, JSON.stringify(modifs));
        localStorage.setItem(cleTri, triSauve);
      } catch {}
    }
    function appliquerModifs(etat, changements) {
      for (const [cle, changement] of Object.entries(changements)) {
        const valeur = changement.length === 3 ? changement[1] : changement.slice(1);
        if (valeur.length) etat[cle] = valeur[0];
        else delete etat[cle];
      }
    }
    async function synchroniserTri() {
      if (synchroEnCours || signal.aborted || defilement || anciennesCases.length || !cadre.isConnected) return;
      synchroEnCours = true;
      const envoi = {...modifs};
      const ecriture = Object.keys(envoi).length || initial;
      let confirme = false;
      try {
        const envoyer = () => fetch(RELAIS + "/cap", {
          method: "POST", credentials: "same-origin", cache: "no-store",
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify(ecriture ? {
            action:"regler_canevas", modifs:envoi, initial:partageConnu ? {} : initial || JSON.parse(triSauve),
          } : {action:"lire_canevas"}),
        });
        let r = await envoyer();
        if (r.status === 400 && Object.values(envoi).some(v => v.length === 3)) {
          // Ancien relais pendant une mise à jour : garder les annulations en attente.
          for (const [cle, v] of Object.entries(envoi)) if (v.length === 3) delete envoi[cle];
          if (!Object.keys(envoi).length) return;
          r = await envoyer();
        }
        if (!r.ok) return;
        const {tri: partage} = await r.json();
        if (signal.aborted || !partage) return;
        for (const [cle, v] of Object.entries(envoi)) if (modifs[cle] === v) {
          if (v.length === 3 && !identique(partage, cle, v[1])) avisAccueil("Home screen changed elsewhere");
          delete modifs[cle];
        }
        initial = null;
        partageConnu = true;
        if (defilement) {
          copierTri();
          return;
        }
        appliquerModifs(partage, modifs);
        const change = Object.keys(partage).length !== Object.keys(tri).length ||
          Object.keys(partage).some(cle => !identique(tri, cle, valeurTri(partage, cle)));
        tri = partage;
        copierTri();
        if (change) {
          signature = null;
          actualiserAtlas();
        }
        confirme = true;
      } catch {
        // La copie et les gestes en attente sont repris au prochain passage en ligne.
      } finally {
        synchroEnCours = false;
        if ((confirme || !ecriture) && Object.keys(modifs).some(cle => modifs[cle] !== envoi[cle])) synchroniserTri();
      }
    }
    function lireTriVisible() {
      if (!document.hidden) synchroniserTri();
    }
    const synchro = setInterval(lireTriVisible, 5000);
    signal.addEventListener("abort", () => clearInterval(synchro), {once:true});
    window.addEventListener("focus", lireTriVisible, {signal});
    window.addEventListener("online", lireTriVisible, {signal});
    document.addEventListener("visibilitychange", lireTriVisible, {signal});
    queueMicrotask(lireTriVisible);
    function sortirDuDossier(id) {
      const avant = tri.dossiersMusiqueWeb?.[id];
      if (avant && avant.id === tri["dossier:" + id]) {
        tri["place:" + id] = avant.place;
        tri["dossier:" + id] = avant.dossier || null;
      } else tri["dossier:" + id] = null;
      delete tri.dossiersMusiqueWeb?.[id];
    }
    function ranger(p, groupe, cellule, dossier = null) {
      delete tri.dossiersMusiqueWeb?.[p.id];
      tri["place:" + p.id] = groupe;
      tri["grille:" + p.id] = cellule;
      tri["dossier:" + p.id] = dossier;
      if (p.site && favori(p)) tri["pin:" + p.id] = false;
    }
    function retirerAccueil(items) {
      const ids = new Set(items.map(({p}) => p.id));
      for (const id of ids) tri["cache:" + id] = true;
      if (ids.has(ouvertIci)) ouvertIci = "";
      tacheIci = agentsIci = "";
      sauver(items.length > 1 ? "Folder hidden" : "Removed from Home");
    }
    function ajouterAccueil(p, cellule, dossier) {
      tri["cache:" + p.id] = false;
      ranger(p, rubrique(p), cellule, dossier ?? null);
    }
    function dossiersIcones(liste) {
      const piles = new Map(), resultat = [];
      for (const q of liste) {
        const id = dossierDe(q.p);
        if (q.favori || !id) { resultat.push(q); continue; }
        if (!piles.has(id)) {
          const pile = {p: {id}, membres: []};
          piles.set(id, pile);
        }
        piles.get(id).membres.push(q);
      }
      return [...piles.values(), ...resultat];
    }
    let dossierOuvert;
    function fermerDossier() {
      if (!dossierOuvert) return;
      const {id, panneau} = dossierOuvert;
      dossierOuvert = null; COMMUN.retirer(fermerDossier);
      const bouton = corps.querySelector(`[data-atlas="${CSS.escape(id)}"]`);
      bouton?.setAttribute("aria-expanded", "false");
      if (panneau.contains(document.activeElement)) bouton?.focus({preventScroll:true});
      panneau.remove();
    }
    function destinationApp(q, depuisTiroir = false) {
      const {p, projet} = q;
      if (p.ouvrir) return p;
      if (appliCommune(p, projet?.p))
        return depuisTiroir && masqueEntree(q) ? p : destinationApp(projet, depuisTiroir);
      if (p.site) return p.href ? p : null;
      if (ouvertIci === p.id || q.sites?.length !== 1 || !arbre()?.observation.travail || !boucle.pret()) return null;
      const decide = boucle.aChoisir(p.id).length || prochainGeste(p.id)?.question;
      const travaille = q.jobs.length || boucle.fiches(p.id).some(f => ["besoin", "prepare", "cours", "verif", "attente", "resultat"].includes(f.phase))
        || p.cartes?.some(c => ["question", "blocked", "incertain", "actif", "review"].includes(c.statut));
      const app = q.sites[0];
      return decide || travaille || masque(app) ? null : app;
    }
    function raccourciApp({p, sites}) {
      if (p.id === "god-pause-maquette") return {id:p.id, ouvrir:ouvrirTelephone, ouvertureDirecte:true};
      if (p.site) return p.href || p.ouvrir ? p : null;
      return sites?.find(s => s.destination && s.destination === siteDuProjet[p.id]) || (sites?.length === 1 ? sites[0] : null);
    }
    function ouvertureIcone(q, defaut) {
      const raccourci = raccourciApp(q);
      const choix = raccourci ? tri["direct:" + raccourci.id] : undefined;
      if (choix === undefined) return {direct: raccourci?.ouvertureDirecte ? raccourci : defaut};
      return {direct: choix ? raccourci : null, menu: !choix};
    }
    const adresseApp = app => ({href: app.href, target: app.empreinte ? "_self" : "_blank", rel: "noopener noreferrer"});
    function memeDestination(a, b) {
      if (!a || !b) return false;
      try { return new URL(a, location.href).href === new URL(b, location.href).href; }
      catch { return false; }
    }
    function lienApplication(app, texte, classe, nom, fermer) {
      if (app?.href) return h("a", {class: "ui-btn " + classe, ...adresseApp(app), "aria-label": nom, click: fermer}, texte);
      if (app?.ouvrir) return btn(texte, () => { fermer?.(); app.ouvrir(); }, classe, {"aria-label": nom});
      return null;
    }
    function etatFenetre(b, direct) {
      if (!window.QG_FENETRES.a(direct?.site)) return;
      b.dataset.fenetre = direct.site;
      b.setAttribute("aria-expanded", String(window.QG_FENETRES.ouverte(direct.site)));
    }
    function contenuDossier({p, membres}) {
      const liens = membres.map(q => {
        const {p} = q, projet = projetDe(q);
        const {direct, menu} = triActif ? {} : ouvertureIcone(q, !projet && (destinationApp(q) || (p.ouvrir && p)));
        const app = direct?.href, choix = !triActif && !direct && (projet || menu);
        const logo = embleme(p);
        const b = h(app ? "a" : "button", {class:"ui-btn projet-icone", "data-projet":p.id, title:court(p),
          "data-grand":grand(p) ? "" : null,
          "data-ouverture-directe":direct ? "" : null,
          "aria-haspopup":choix ? "dialog" : null,
          ...(app ? adresseApp(direct) : {type:"button", click:() => {
            if (triActif) return reglerIcone(p, q.projet?.p);
            if (choix) return optionsIcone(b, q);
            fermerDossier();
            direct?.ouvrir?.();
          }})}, logo, txt(court(p), "mp-nom"));
        etatFenetre(b, direct);
        b.draggable = false;
        b.ondragstart = e => e.preventDefault();
        clavierMenu(b, () => optionsIcone(b, q));
        return b;
      });
      const grille = h("div", {class:"mp-contenu", tabindex:0, "aria-label":"Folder contents", role:"group"}, ...liens);
      const crayon = ico("Rename folder", "renommer", () => nommer(p.id));
      const entete = h("header", {}, h("h2", {id:"mp-titre-dossier"}, nomDossier(p.id)), crayon,
        ico("Close", "fermer", fermerDossier));
      return h("section", {class:"mp-tri mp-dossier", "aria-labelledby":"mp-titre-dossier"}, entete, grille);
    }
    function boutonDossier(q) {
      const {p, membres} = q, nom = nomDossier(p.id);
      const ouvrir = e => {
        const refermer = dossierOuvert?.id === p.id;
        fermerDossier();
        if (refermer) return;
        const panneau = contenuDossier(q);
        depotAccueil.monde.append(panneau);
        // Centrer une seule fois, dans les coordonnées de la carte.
        const [x, y, zoom] = position;
        const haut = sousTete();
        const gauche = (corps.clientWidth / 2 - x) / zoom - panneau.offsetWidth / 2;
        const marge = Math.max(0, (corps.clientHeight - haut - panneau.offsetHeight * zoom) / 2);
        panneau.style.translate = `${gauche}px ${(haut + marge - y) / zoom}px`;
        dossierOuvert = {id:p.id, panneau, membres};
        COMMUN.couche(fermerDossier, () => cadre.isConnected && dossierOuvert, fermerDossier, () => dossierOuvert.panneau);
        e.currentTarget.setAttribute("aria-expanded", "true");
        if (!e.detail) panneau.querySelector("button").focus({preventScroll:true});
      };
      const mini = membres.slice(0, 4).map(({p}) => p.site ? embleme(p) : h("span", {"data-projet":p.id}, embleme(p)));
      return btn(h("span", {class:"mp-mini", "aria-hidden":"true"}, ...mini), ouvrir, "carte-noeud carte-point atlas-projet mp-pile" + (triActif ? " mp-editable" : ""),
        {"data-atlas":p.id, title:nom, "aria-expanded":String(dossierOuvert?.id === p.id), "aria-description":membres.length + (membres.length > 1 ? " items" : " item")}, txt(nom, "mp-nom"));
    }
    // Une carte posée dans la grille garde un entier, ramené dans les colonnes de chaque écran.
    // Posée à côté, elle garde sa case [colonne, rangée], même négative, telle quelle partout.
    const cleWidget = q => "grille:widget:" + q.p.id;
    const aWidget = q => Number.isInteger(tri[cleWidget(q)]) || Array.isArray(tri[cleWidget(q)]);
    const caseWidget = ({colonnes}, q) => {
      const v = tri[cleWidget(q)];
      return Array.isArray(v) ? v : [Math.min(colonnes - 1, v % 100), Math.floor(v / 100)];
    };
    const dansGrille = (g, [x, y]) => x >= 0 && x < g.colonnes && y >= 0;
    const borneCase = v => Math.max(-950, Math.min(950, v)); // limite de cap_canevas.py
    const rangIcone = (grille, [x, y]) => y * grille.colonnes + x;
    function planGrille(grille, elements, pousser = false) {
      const {colonnes} = grille, prises = new Set(["0,0"]), plan = new Map(), enAttente = [];
      // L’heure et l’activité occupent les rangées au-dessus de la grille.
      for (let v = -Math.ceil(grille.haut / grille.ligne); v < 0; v++)
        for (let u = 0; u < colonnes; u++) prises.add(u + "," + v);
      function occuper(n, [x, y]) {
        const cases = [];
        for (let v = y; v < y + (n.lignes || 1); v++)
          for (let u = x; u < x + (n.emprise || 1); u++) cases.push(u + "," + v);
        if (cases.some(c => prises.has(c))) return false;
        for (const c of cases) prises.add(c);
        plan.set(n, [x, y]);
        return true;
      }
      function decaler(n, cellule) {
        if (!dansGrille(grille, cellule)) {
          let [x, y] = cellule;
          while (!occuper(n, [x, y])) y++;
          return;
        }
        for (let rang = rangIcone(grille, cellule); ; rang++) {
          const u = rang % colonnes, v = Math.floor(rang / colonnes);
          if (occuper(n, [u, v])) return;
        }
      }
      for (const [n, cible] of elements) {
        if (cible && occuper(n, cible)) continue;
        if (pousser) decaler(n, cible || [1, 0]);
        else enAttente.push([n, cible || [1, 0]]);
      }
      for (const [n, c] of enAttente) decaler(n, c);
      return plan;
    }
    const cibleGrille = ({debut, haut, pas, ligne}, x, y) => [
      borneCase(Math.round((x - debut) / pas)), borneCase(Math.round((y - haut) / ligne)),
    ];
    const pointGrille = (g, [x, y]) => [g.debut + x * g.pas, g.haut + y * g.ligne];
    const memeCase = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
    const membresGrille = g => [...g.widgets, ...g.cases];
    function planDepot(g, priorite) {
      const cle = n => n.carte ? cleWidget(n.q) : n.q.p.id;
      const deplaces = new Set([...priorite.keys()].map(cle));
      const autres = membresGrille(g).filter(n => !deplaces.has(cle(n))).map(n => [n, n.cellule]);
      const premiers = [...priorite].map(([n, [x, y]]) => {
        if (x || y) return [n, [x, y]];
        return [n, g.colonnes > 1 ? [1, 0] : [0, 1]];
      });
      autres.sort(([, a], [, b]) => a[1] - b[1] || a[0] - b[0]);
      return planGrille(g, [...premiers, ...autres], true);
    }
    function sauverCases(g, plan) {
      for (const [n, cellule] of plan) {
        if (n.carte) {
          if (!memeCase(n.cellule, cellule)) tri[cleWidget(n.q)] = dansGrille(g, cellule) ? cellule[1] * 100 + cellule[0] : cellule;
        } else {
          // Les icônes automatiques gardent aussi leur case quand un widget libère un espace.
          tri["grille:" + n.q.p.id] = rangIcone(g, cellule);
        }
      }
    }
    function basGrille(g, plan) {
      // Une carte posée à côté de la grille ne repousse pas ce qui suit.
      return g.haut + g.ligne * Math.max(1, ...[...plan].filter(([n, [x]]) => x < g.colonnes && x + (n.emprise || 1) > 0)
        .map(([n, c]) => c[1] + (n.lignes || 1)));
    }
    function translater(n, dx = 0, dy = 0, dxTaches = dx) {
      n.b.style.translate = `${n.x + dx}px ${n.y + dy}px`;
      for (const t of n.taches || []) t.b.style.translate = `${t.x + dxTaches}px ${t.y + dy}px`;
      if (n.trait) n.trait.style.translate = `${dxTaches}px ${dy}px`;
    }
    function prevoirGrille(g, plan, source) {
      for (const n of membresGrille(g)) {
        if (source.includes(n)) continue;
        const [x, y] = plan.has(n) ? pointGrille(g, plan.get(n)) : [n.x, n.y];
        translater(n, x - n.x, y - n.y);
      }
      const dy = plan.size ? basGrille(g, plan) - g.bas : 0;
      for (const n of g.automatiques) if (!source.includes(n))
        translater(n, 0, dy);
      g.traitsAuto.style.translate = `0px ${dy}px`;
    }
    function grouper(items, cible, cellule, horsGrille = false) {
      const id = cible.membres ? cible.p.id : "pile:" + crypto.randomUUID();
      if (!horsGrille || !cible.membres) tri["grille:" + id] = cellule;
      if (!cible.membres) ranger(cible.p, rubrique(cible.p), null, id);
      for (const {p} of items) {
        if (horsGrille) ajouterAccueil(p, null, id);
        else ranger(p, rubrique(p), null, id);
      }
      sauver("Moved into a folder");
      if (!cible.membres) nommer(id, true);
    }
    function depotDansAccueil(e, {grille, monde}, partout = false) {
      if (!position || !monde.isConnected) return false;
      const r = corps.getBoundingClientRect();
      const [, y, z] = position;
      return e.clientX >= r.left && e.clientX < r.right && e.clientY < r.bottom &&
        e.clientY >= r.top + (partout ? sousTete() : Math.max(sousTete(), y + grille.haut * z - 8));
    }
    function glisserVersAccueil(b, q, {grille, monde, ecart}) {
      const fantome = b.cloneNode(true);
      fantome.className = "ui-btn carte-noeud carte-point atlas-projet mp-case mp-fantome";
      fantome.dataset.atlas = q.p.id;
      fantome.setAttribute("aria-hidden", "true");
      fantome.tabIndex = -1;
      const w = grille.pas - ecart, h = grille.ligne - ecart;
      fantome.style.width = w + "px";
      fantome.style.height = h + "px";
      monde.append(fantome);
      const glisse = glisserIcone({b:fantome, q, w, h}, grille, monde, true);
      return {suivre:glisse.suivre, finir(deposer) {
        fantome.remove();
        glisse.finir(deposer);
      }};
    }
    function glisserIcone(source, grille, monde, horsGrille = false) {
      const {pas, ligne, debut, haut, colonnes} = grille;
      const rang = ([x,y]) => y * colonnes + x;
      const cases = grille.cases;
      const origine = horsGrille ? cases.find(n => n.q.p.id === source.q.p.id) : source;
      const lot = !horsGrille && choixIcones.has(source.q.p.id)
        ? [...choixIcones].map(id => cases.find(n => n.q.p.id === id)).filter(Boolean) : [source];
      if (lot.length > 1) source.b.dataset.lot = lot.length;
      const repere = h("div", {class:"mp-aimant", "aria-hidden":"true"});
      monde.append(repere);
      source.b.classList.add("mp-glisse");
      const mobiles = horsGrille && origine ? [origine] : lot;
      let cible, depot, plan = new Map();
      function suivre(x, y) {
        source.b.style.translate = (x - source.w / 2) + "px " + (y - source.h / 2) + "px";
        // Le centre regroupe, le bord décale les voisins.
        cible = !source.q.membres && cases.find(n => n !== origine && !lot.includes(n) &&
          Math.hypot((n.x+n.w/2-x)/pas, (n.y+n.h*0.36-y)/ligne) < 0.32);
        repere.textContent = cible ? (cible.q.membres ? "Add" : "Group") : "";
        const a = Math.max(0, Math.min(colonnes-1, Math.round((x - debut - source.w/2) / pas)));
        const b = Math.max(0, Math.round((y - source.h / 2 - haut) / ligne));
        const rangDepot = Math.max(grille.premiereCase, rang([a,b]));
        const colonne = rangDepot % colonnes, rangee = Math.floor(rangDepot / colonnes);
        depot = [colonne, rangee];
        if (grille.widgets.length) {
          plan = cible ? new Map() : planDepot(grille, new Map(mobiles.map((n, i) => [
            n, [(rangDepot + i) % colonnes, Math.floor((rangDepot + i) / colonnes)],
          ])));
          prevoirGrille(grille, plan, mobiles);
          depot = plan.get(mobiles[0]) || depot;
        }
        const [u, v] = pointGrille(grille, depot);
        repere.style.translate = u + "px " + v + "px";
        repere.style.width = source.w + "px";
        repere.style.height = source.h + "px";
      }
      return {suivre, finir(valider) {
        repere.remove();
        delete source.b.dataset.lot;
        source.b.classList.remove("mp-glisse");
        if (!horsGrille) source.b.style.translate = source.x + "px " + source.y + "px";
        if (grille.widgets.length) prevoirGrille(grille, new Map(), []);
        if (!valider || !depot) return;
        if (plan.size) {
          if (horsGrille) {
            plan.delete(source);
            ajouterAccueil(source.q.p, rang(depot));
          }
          sauverCases(grille, plan);
          sauver(horsGrille ? "Added to Home" : "Moved");
          return;
        }
        if (!horsGrille) for (const n of cases) tri["grille:" + n.q.p.id] = rang(n.cellule);
        if (cible) return grouper(lot.map(n => n.q), cible.q, rang(cible.cellule), horsGrille);
        if (horsGrille) {
          const occupe = cases.find(n => n.cellule[0] === depot[0] && n.cellule[1] === depot[1]);
          if (occupe && occupe !== origine) {
            const prises = new Set(cases.map(n => rang(n.cellule)));
            let libre = origine ? rang(origine.cellule) : grille.premiereCase;
            if (!origine) while (prises.has(libre)) libre++;
            tri["grille:" + occupe.q.p.id] = libre;
          }
          ajouterAccueil(source.q.p, rang(depot));
          sauver("Added to Home");
          return;
        }
        const debutLot = rang(depot);
        const libres = lot.map(n => rang(n.cellule)).filter(c => c < debutLot || c >= debutLot + lot.length);
        for (const n of cases) {
          const i = rang(n.cellule) - debutLot;
          if (!lot.includes(n) && i >= 0 && i < lot.length) tri["grille:" + n.q.p.id] = libres.shift();
        }
        lot.forEach(({q}, i) => {
          const pos = debutLot + i;
          if (q.membres) tri["grille:" + q.p.id] = pos;
          else ranger(q.p, rubrique(q.p), pos);
        });
        sauver("Moved");
      }};
    }
    const tailleCarte = q => "taille-carte:" + q.p.id;
    // Une taille se compte en cases des applis : [colonnes, rangées]. Les anciennes, en pixels, faisaient au moins 144 de large.
    const casesTaille = (g, w, h) => [
      Math.min(100, Math.max(2, Math.round((w + g.ecart) / g.pas))), Math.min(100, Math.max(1, Math.round((h + g.ecart) / g.ligne))),
    ];
    function pixelsTaille(g, taille) {
      const [u, v] = taille[0] < 144 ? taille : casesTaille(g, ...taille);
      return [u * g.pas - g.ecart, v * g.ligne - g.ecart];
    }
    function appliquerTailleCarte(b, largeur, hauteur = 0) {
      b.style.width = largeur + "px";
      b.style.height = hauteur ? hauteur + "px" : "";
      b.toggleAttribute("data-dimensions-carte", hauteur > 0);
    }
    function redimensionnerCarte(source, g, departX, departY) {
      const {b, w, h} = source;
      const avant = [b.style.width, b.style.height, b.style.minHeight, b.hasAttribute("data-dimensions-carte")];
      b.classList.add("mp-redimensionne");
      let taille, plan;
      return {
        suivre(x, y) {
          const cases = casesTaille(g, w + x - departX, h + y - departY);
          if (memeCase(taille, cases)) return;
          taille = cases;
          const widget = g.dimensionner(source, taille);
          b.style.minHeight = "";
          appliquerTailleCarte(b, widget.w, widget.h);
          translater(source, 0, 0, widget.w - w);
          if (source.cellule) {
            plan = planDepot(g, new Map([[widget, source.cellule]]));
            prevoirGrille(g, plan, [source]);
          }
        },
        finir(valider) {
          b.classList.remove("mp-redimensionne");
          if (valider && taille && (b.offsetWidth !== Math.round(w) || b.offsetHeight !== h)) {
            tri[tailleCarte(source.q)] = taille;
            if (plan) sauverCases(g, plan);
            sauver("Size changed");
          } else {
            [b.style.width, b.style.height, b.style.minHeight] = avant;
            b.toggleAttribute("data-dimensions-carte", avant[3]);
            translater(source);
            if (plan) prevoirGrille(g, new Map(), []);
          }
        },
      };
    }
    function glisserCarte(source, g, monde, departX, departY) {
      const style = source.b.style, avant = [style.width, style.minHeight];
      const widget = source.cellule ? source : g.dimensionner(source);
      if (widget !== source) {
        style.width = widget.w + "px";
        style.minHeight = "";
      }
      const repere = h("div", {class:"mp-aimant", "aria-hidden":"true", hidden:""});
      monde.append(repere);
      source.b.classList.add("mp-glisse");
      const decX = (departX - source.x) * widget.w / source.w, decY = departY - source.y;
      let cellule, plan = new Map();
      return {
        suivre(x, y) {
          const u = x - decX, v = y - decY;
          translater(source, u - source.x, v - source.y, u - source.x + widget.w - source.w);
          const cible = cibleGrille(g, u, v);
          // Lâcher sur l’heure annule ; partout ailleurs la carte se pose.
          const horsGrille = y < g.haut - 8 && y >= 0 && x >= g.debut && x < g.debut + g.colonnes * g.pas;
          if (memeCase(cellule, cible) && repere.hidden === horsGrille) return;
          cellule = cible;
          plan = planDepot(g, new Map([[widget, cible]]));
          const [a, b] = pointGrille(g, plan.get(widget));
          repere.hidden = horsGrille;
          repere.style.translate = `${a}px ${b}px`;
          repere.style.width = widget.w + "px";
          repere.style.height = widget.h + "px";
          prevoirGrille(g, repere.hidden ? new Map() : plan, [source]);
        },
        finir(valider) {
          repere.remove();
          source.b.classList.remove("mp-glisse");
          if (!valider || repere.hidden || !plan.size) {
            [style.width, style.minHeight] = avant;
            translater(source);
            prevoirGrille(g, new Map(), []);
            return;
          }
          const [x, y] = pointGrille(g, plan.get(widget));
          translater(source, x - source.x, y - source.y, x - source.x + widget.w - source.w);
          sauverCases(g, plan);
          sauver("Card moved");
        },
      };
    }
    // L'inverse porte sur les seules clés modifiées. Le serveur vérifie leur valeur
    // dans la transaction, y compris si Annuler est rejoué après une coupure.
    const valeurTri = (etat, cle) => Object.hasOwn(etat, cle) ? [etat[cle]] : [];
    const identique = (etat, cle, valeur) => JSON.stringify(valeurTri(etat, cle)) === JSON.stringify(valeur);
    const avis = h("div", {class:"mp-annulation", role:"status", hidden:""});
    cadre.append(avis);
    let dernierRetour, delaiRetour;
    signal.addEventListener("abort", () => clearTimeout(delaiRetour));
    function avisAccueil(texte, retour) {
      clearTimeout(delaiRetour);
      dernierRetour = retour;
      avis.replaceChildren(texte);
      if (retour) avis.append(btn("Cancel", () => {
        if (Object.entries(retour).some(([cle, v]) => !identique(tri, cle, v[2])))
          return avisAccueil("Home screen changed elsewhere");
        appliquerModifs(tri, retour);
        Object.assign(modifs, retour);
        enregistrerTri();
        avisAccueil("Change undone");
      }));
      avis.hidden = false;
      delaiRetour = setTimeout(() => { avis.hidden = true; dernierRetour = null; }, retour ? 10000 : 3000);
    }
    function sauver(texte = "Home screen changed", prolonger = false) {
      choixIcones.clear();
      const avant = JSON.parse(triSauve), apres = JSON.parse(JSON.stringify(tri));
      const geste = crypto.randomUUID(), inverse = crypto.randomUUID();
      const retour = prolonger && dernierRetour || {};
      for (const cle of new Set([...Object.keys(avant), ...Object.keys(apres)])) {
        if (JSON.stringify(avant[cle]) === JSON.stringify(apres[cle])) continue;
        modifs[cle] = [geste, ...valeurTri(apres, cle)];
        retour[cle] = [inverse, valeurTri(avant, cle), valeurTri(apres, cle)];
      }
      for (const v of Object.values(retour)) v[0] = inverse;
      enregistrerTri();
      if (Object.keys(retour).length) avisAccueil(texte, retour);
    }
    function enregistrerTri() {
      copierTri();
      queueMicrotask(synchroniserTri);
      dialogue.close();
      signature = null;
      actualiserAtlas();
    }
    function bloquerClicResiduel() {
      const clic = new AbortController(), opt = {capture: true, signal: clic.signal};
      document.addEventListener("pointerdown", () => clic.abort(), opt);
      document.addEventListener("click", e => {
        if (e.detail || e.pointerType) { e.preventDefault(); e.stopImmediatePropagation(); }
        clic.abort();
      }, opt);
      setTimeout(() => clic.abort(), 500);
    }
    function ouvrirMenu(classe, entete, ...contenu) {
      quitterSuperposition();
      remplissageTiroir = null;
      dialogue.className = classe ? "mp-tri " + classe : "mp-tri";
      dialogue.replaceChildren(...[entete, ...contenu].filter(Boolean));
      appuiDansMenu = false;
      if (!dialogue.open) COMMUN.modale(dialogue, () => {
        if (annulerGlisseTiroir) annulerGlisseTiroir();
        else dialogue.close();
      });
      dialogue.scrollTop = 0;
    }
    // La fiche d’un projet passe devant l’accueil : la grille ne bouge pas.
    function quitterSuperposition() {
      if (!enSuperposition) return;
      [ouvertIci, ficheIci, poleIci, lectureIci] = enSuperposition; // la carte dépliée dessous retrouve son état
      enSuperposition = null;
    }
    dialogue.addEventListener("close", () => {
      if (dialogue.open) return; // déjà rouvert sur autre chose
      const vu = enSuperposition && ouvertIci;
      quitterSuperposition();
      actualiserAtlas();
      if (vu && (document.activeElement === document.body || dialogue.contains(document.activeElement))) {
        // Son icône, sinon son dossier, et seulement s’ils sont à l’écran : le canevas se déplace pour montrer le focus.
        const p = index.projets.find(p => p.id === vu), ids = [vu, p && dossierDe(p)];
        [...corps.querySelectorAll(".mp-case")].find(b => {
          const r = b.getBoundingClientRect();
          return ids.includes(b.dataset.atlas) && r.top >= sousTete() && r.bottom <= innerHeight;
        })?.focus({preventScroll: true});
      }
    });
    function superposer(p) {
      window.QG_REPRISE?.projet(p.id, court(p));
      const contenu = h("div", {class: "mp-fiche-contenu"});
      let affiche;
      function remplir() {
        const q = catalogueProjets(arbre(), true).get(p.id);
        if (!q) return dialogue.close();
        const a = avancee(q);
        const cle = JSON.stringify([cleIci(), a, q.jobs.map(cleTache), q.sites?.map(s => s.href), q.enfants?.map(e => e.id)]);
        if (affiche === cle) return;
        affiche = cle;
        const focus = document.activeElement, rameau = contenu.contains(focus) ? focus.closest("[data-rameau]")?.dataset.rameau : null;
        const champ = champIci(), haut = dialogue.scrollTop;
        const resume = [];
        if (a.etat) resume.push(h("strong", {class:"avance-etat"}, point(a.ton), a.etat));
        for (const c of q.jobs) resume.push(txt(sansProjet(c.titre, p)));
        if (a.geste?.texte) resume.push(btn(a.geste.texte, () => { dialogue.close(); ouvrirChat(a.geste); }, "calme"));
        if (a.resultat) resume.push(txt(a.resultat));
        if (a.lien) resume.push(h("a", {href:a.lien, target:"_blank", rel:"noopener noreferrer"}, "View result"));
        const appui = ouvertureRapide(q, !!raccourciApp(q)?.ouvertureDirecte);
        if (appui) { appui.classList.remove("ui-btn"); resume.push(appui); }
        contenu.replaceChildren(...resume, ...rameaux({...q, recent: false}).map(({genre, items}) =>
          h("div", {class: "mp-rameaux", "data-genre": genre}, ...items)));
        dialogue.scrollTop = haut;
        (champ || (rameau ? contenu.querySelector(`[data-rameau="${CSS.escape(rameau)}"]`) : null))?.focus({preventScroll: true});
      }
      ouvrirMenu("mp-fiche", enteteMenu(court(p)), contenu);
      enSuperposition = [ouvertIci, ficheIci, poleIci, lectureIci];
      deplier(p);
      remplissageTiroir = remplir;
      remplir();
      actualiserAtlas();
    }
    function enteteMenu(nom) {
      return h("header", {}, h("h2", {id:"mp-titre"}, nom), ico("Close", "fermer", () => dialogue.close()));
    }
    function regler(nom, ...actions) {
      ouvrirMenu("", enteteMenu(nom), ...actions);
    }
    function nommer(id, creation = false) {
      const champ = h("input", {maxlength:40, value:nomDossier(id) === "Folder" ? "" : nomDossier(id), placeholder:"Folder", "aria-label":"Folder name"});
      const valider = () => {
        tri["nom:" + id] = champ.value.trim() || "Folder";
        sauver(creation ? "Folder created" : "Folder renamed", creation);
      };
      champ.onkeydown = e => { if (e.key === "Enter") valider(); };
      regler("Folder name", champ, btn("Save", valider));
      champ.select();
    }
    const ancreIcone = b => (b.querySelector(".embleme, .mp-mini") || b).getBoundingClientRect();
    const projetDe = q => q.projet?.p || (q.p.site || q.hors ? null : q.p);
    function optionsIcone(b, q) {
      const {p, membres} = q;
      if (!membres) return menuApplication(b, q, projetDe(q), {
        visible: true, nom: "Remove from Home", faire: () => retirerAccueil([{p}]),
      });
      const rect = ancreIcone(b);
      ouvrirMenu("mp-contextuel ui-actions-menu", enteteMenu(nomDossier(p.id)),
        option("renommer", "Rename", () => nommer(p.id)), option("dissocier", "Ungroup", () => {
        for (const {p: membre} of membres) sortirDuDossier(membre.id);
        sauver("Folder ungrouped");
      }), h("hr"), option("masquer", "Hide folder", () => retirerAccueil(membres)));
      ancrerMenu(dialogue, rect);
    }
    function ouvertureRapide(q, defaut) {
      const app = raccourciApp(q);
      if (!app) return null;
      const cle = "direct:" + app.id;
      return h("label", {class:"ui-btn ui-choix"}, dessin("eclair"), h("span", {}, "Quick launch"),
        h("input", {type:"checkbox", role:"switch", class:"ui-bascule", checked:(tri[cle] ?? defaut) ? "" : null, change:e => {
          tri[cle] = e.currentTarget.checked;
          sauver();
        }}));
    }
    // Ni les liens déjà proposés ni le bouton Idées ne justifient une deuxième fenêtre.
    function ficheUtile(p) {
      if (window.QG_HERMES && p && !p.site) return true;
      if (!p) return false;
      const q = catalogueProjets(arbre(), true, false, p.id).get(p.id);
      if (!q) return false;
      const a = avancee(q);
      return !!(a.etat || a.geste?.texte || boucle.fiches(p.id).length || q.enfants?.length || aArbre(p));
    }
    function menuApplication(b, q, projet, accueil) {
      if (projet) window.QG_REPRISE?.projet(projet.id, court(projet));
      const {p} = q, rect = b.getBoundingClientRect();
      const acces = lancements(p.site ? {p, sites: p.href && !p.ouvrir ? [p] : []} : q, true);
      const ouvrir = p.ouvrir && ico("Open app", "lienExterne", window.QG_FENETRES.a(p.site) ? () => window.QG_FENETRES.ouvrir(p.site) : () => p.ouvrir(), "Open app");
      if (ouvrir) acces.push(ouvrir);
      for (const action of acces) action.addEventListener("click", () => dialogue.close(), {capture: true});
      const accueilApp = option(accueil.visible ? "masquer" : "plus", accueil.nom, accueil.faire);
      if (accueil.visible) accueilApp.classList.add("mp-retirer");
      const appui = ouvertureRapide(q, b.hasAttribute("data-ouverture-directe") || (triActif && !projet && !!p.site));
      const fermer = () => dialogue.close();
      const voir = ficheUtile(projet) ? ico("View project", "dossier", () => {
        fermer();
        toile.ficheProjet(projet.id);
      }, "View project") : null;
      const autres = projet && !voir && !acces.length ? actionsProjet(projet, fermer) : [];
      const actions = [...acces, voir, appui, ...autres].filter(Boolean);
      ouvrirMenu("mp-contextuel mp-menu-app ui-actions-menu", null, h("h2", {id:"mp-titre", hidden:""}, court(p)),
        ...actions, projet && affichageProjet(projet.id, fermer).groupe,
        (actions.length || projet) && h("hr"), accueilApp);
      ancrerMenu(dialogue, rect);
      dialogue.querySelector(".ui-btn")?.focus({preventScroll: true});
    }
    function clavierMenu(b, ouvrir) {
      b.oncontextmenu = e => {
        e.preventDefault();
        if (e.pointerType === "mouse") ouvrir();
      };
      b.onkeydown = e => {
        if (e.key !== "F2" && e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
        e.preventDefault();
        ouvrir();
      };
    }
    function epinglerAppli(p) {
      const epingle = favori(p);
      return option("epingle", epingle ? "Unpin" : "Pin", () => {
        tri["pin:" + p.id] = !epingle;
        sauver();
      });
    }
    function reglerIcone(p, projet = p.site ? null : p) {
      const bascule = (k, etat, oui, non) => option(etat ? "reduire" : "ouvrir", etat ? oui : non, () => {
        tri[k + ":" + p.id] = !etat;
        sauver();
      });
      const tous = option(tri.grand ? "reduire" : "ouvrir", tri.grand ? "Collapse all" : "Expand all", () => {
        tri.grand = !tri.grand;
        for (const k of Object.keys(tri)) if (k.startsWith("grand:")) delete tri[k];
        sauver();
      });
      ouvrirMenu("ui-actions-menu", enteteMenu(court(p)), ficheUtile(projet) && option("dossier", "View project", () => {
        dialogue.close();
        toile.ficheProjet(projet.id);
      }), p.site ? epinglerAppli(p) : null,
        projet && affichageProjet(projet.id, () => dialogue.close()).groupe,
        dossierDe(p) ? option("sortir", "Move out of folder", () => { sortirDuDossier(p.id); sauver(); }) : null,
        bascule("grand", grand(p), "Collapse", "Increase"), tous,
        h("hr"), option("masquer", "Remove from Home", () => retirerAccueil([{p}])));
    }
    toile.actualiser = actualiserAtlas;
    toile.modifier = (actif = !triActif) => {
      if (actif === triActif) return;
      replier();
      if (!portefeuille || !fiche.hidden) projets();
      triActif = actif;
      choixIcones.clear();
      const bouton = nav.querySelector("[data-modifier]");
      bouton.hidden = !triActif;
      bouton.setAttribute("aria-pressed", String(triActif));
      signature = null;
      actualiserAtlas();
    };
    function atelier() {
      const suivi = arbre(), mot = texte(filtre.trim());
      const dossiers = groupes(catalogueProjets(suivi, true, false, enSuperposition ? "" : ouvertIci), mot);
      const vue = dossiers.flatMap(g => g.blocs);
      const estIci = q => !enSuperposition && !q.hors && q.p.id === ouvertIci;
      const simples = vue.filter(q => !masque(q.p) && !(q.recent && archive(q.p)) &&
        !q.sites?.some(s => s.ouvrir && s.destination === siteDuProjet[q.p.id]) &&
        ((!q.recent && !q.jobs.length && !estIci(q) && (mot || !aWidget(q))) || dossierDe(q.p) ||
          (dossierDe(q.p) === null && Number.isInteger(caseDe(q.p)))));
      const actifs = vue.filter(q => q.jobs.length);
      const tous = actifs.flatMap(q => q.jobs), n = tous.filter(c => !c.doute).length, flous = tous.length - n;
      const note = suivi === false ? "Activity unavailable" : !suivi ? "Loading activity…" :
        (n ? n + " in progress" : mot ? "No active tasks here" : "No active tasks") +
        (flous ? " · " + flous + " to confirm" : "") +
        (suivi.observation.travail ? "" : " · Partial report");
      const premiers = vue.filter(q => q.recent);
      const cle = JSON.stringify([document.documentElement.style.cssText, mot, note, !!enSuperposition || cleIci(), dossiers.map(g => g.nom), premiers.map(q => Object.values(avancee(q))), vue.map(q => [q.p.id, q.enfants?.map(e => e.id), q.sites?.map(s => s.href), place(q.p.id), q.p.nom, q.p.arbre?.phase, q.p.arbre?.ouverte,
        destinationApp(q)?.href, q.jobs.map(cleTache)])]);
      if (signature === cle || defilement) return;
      signature = cle;
      const focus = document.activeElement?.dataset, champ = champIci();
      annulerPlan();
      statutAtlas.textContent = note;
      // Lu à voix haute dans tous les cas, visible seulement s’il manque un relevé ou pendant une recherche ; l’attente, elle, se lit dans l’en-tête.
      const annoncer = !!mot || suivi === false || !!suivi && !suivi.observation.travail;
      statutAtlas.className = annoncer ? "atlas-note" : "carte-lecteur";
      statutAtlas.style.width = "";
      if (mot) fermerDossier();
      if (mot && !vue.length) {
        depotAccueil = null;
        corps.replaceChildren(h("p", { class: "atlas-vide" }, "No matching project or task."));
        return;
      }
      const monde = h("div", { class: "carte-monde atlas" }),
        traits = svg("svg", { "aria-hidden": "true", width: 1, height: 1 }),
        traitsAuto = svg("g", {}),
        presents = [], W = corps.clientWidth, mobile = W < 820, haut = sousTete();
      traits.append(traitsAuto);
      monde.append(traits);
      corps.replaceChildren(monde);
      const marge = mobile ? 16 : 32, largeur = mobile ? W - 2 * marge : Math.min(W - 2 * marge, 1260);
      const gauche = mobile ? marge : (W - largeur) / 2, intervalle = mobile ? 12 : 18, ecart = 8;
      const ligne = (x, y, u, v, ton = "var(--trait-fort)") => {
        const m = (x + u) / 2;
        traitsAuto.append(svg("path", { d: `M${x} ${y} C${m} ${y} ${m} ${v} ${u} ${v}`, fill: "none", stroke: ton, "stroke-width": "var(--e-fort)" }));
      };
      function poser(b, x, y, w, differer = false) {
        b.style.width = w + "px";
        monde.append(b);
        const n = { b, x, y, w, h: differer ? 0 : b.offsetHeight };
        presents.push(n);
        return n;
      }
      let y = 14 + haut + (annoncer ? poser(statutAtlas, gauche, 14 + haut, largeur).h + intervalle : 0);
      if (!annoncer) monde.append(statutAtlas);
      function basculeAccueil(q, projet) {
        const {p} = q, lie = !p.ouvrir && appliCommune(p, projet) && tri["cache:" + p.id] !== false;
        const visible = depotAccueil?.visibles.has(p.id) ||
          (lie && depotAccueil?.visibles.has(projet.id) && !masqueEntree(q));
        const nom = visible ? "Remove from Home" : "Add to Home";
        const faire = () => {
          if (visible) retirerAccueil(lie ? [{p: projet}] : [q]);
          else {
            const cible = lie && masque(projet) && !masque(p) ? projet : p;
            tri["cache:" + cible.id] = false;
            sauver("Added to Home");
          }
        };
        return {visible, nom, faire};
      }
      function priseTiroir(b, q, projet) {
        const menu = () => menuApplication(b, q, projet || projetDe(q), basculeAccueil(q, projet));
        b.draggable = false;
        b.ondragstart = e => e.preventDefault();
        clavierMenu(b, menu);
        b.onpointerdown = debut => {
          if (!debut.isPrimary || debut.button || !depotAccueil) return;
          defilement = true;
          const geste = new AbortController(), opt = {capture: true, signal: geste.signal};
          // Le tiroir reste ouvert entre deux relevés : prendre la grille actuellement affichée.
          const accueil = depotAccueil, catalogue = b.closest(".mp-catalogue");
          const haut = catalogue.scrollTop, hautDialogue = dialogue.scrollTop;
          let pret = debut.pointerType === "mouse", maintien = false, glisse;
          const attente = setTimeout(() => {
            pret = maintien = true;
            b.classList.add("mp-prise");
          }, 300);
          const continuer = e => {
            if (e.pointerId !== debut.pointerId || Math.hypot(e.clientX - debut.clientX, e.clientY - debut.clientY) < 7 && !glisse) return;
            if (!pret || !accueil.monde.isConnected) return finir(false);
            if (!glisse) {
              dialogue.classList.add("mp-tiroir-glisse");
              glisse = glisserVersAccueil(b, q, accueil);
              annulerGlisseTiroir = () => {
                bloquerClicResiduel();
                finir(false);
              };
            }
            if (!position) return finir(false);
            e.preventDefault();
            const r = corps.getBoundingClientRect(), [x, y, z] = position;
            glisse.suivre((e.clientX - r.left - x) / z, (e.clientY - r.top - y) / z);
          };
          function finir(deposer) {
            geste.abort();
            clearTimeout(attente);
            annulerGlisseTiroir = null;
            b.classList.remove("mp-prise");
            defilement = false;
            glisse?.finir(deposer);
            dialogue.classList.remove("mp-tiroir-glisse");
            if (glisse && !deposer) {
              catalogue.scrollTop = haut;
              dialogue.scrollTop = hautDialogue;
            }
            if (!glisse || !deposer) requestAnimationFrame(actualiserAtlas);
          }
          dialogue.addEventListener("cancel", e => {
            if (!glisse) return;
            e.preventDefault();
            annulerGlisseTiroir();
          }, opt);
          dialogue.addEventListener("close", () => finir(false), opt);
          document.addEventListener("pointermove", continuer, opt);
          document.addEventListener("touchmove", e => { if (pret && e.cancelable) e.preventDefault(); }, {...opt, passive:false});
          document.addEventListener("pointercancel", e => { if (e.pointerId === debut.pointerId) finir(false); }, opt);
          document.addEventListener("pointerup", e => {
            if (e.pointerId !== debut.pointerId) return;
            const menuSeul = !glisse && maintien;
            if (glisse || menuSeul) bloquerClicResiduel();
            finir(!!glisse && depotDansAccueil(e, accueil));
            if (menuSeul) menu();
          }, opt);
          signal.addEventListener("abort", () => finir(false), {once: true, signal: geste.signal});
        };
      }
      function tiroir() {
        const champ = h("input", {type:"search", placeholder:"Search", "aria-label":"Search apps or projects",
          autocomplete:"off", enterkeyhint:"search"});
        const entete = h("header", {tabindex:-1, autofocus:""}, h("h2", {id:"mp-titre", hidden:""}, "Applications"), champ);
        const contenu = h("div", {class:"mp-catalogue", role:"region", "aria-label":"Catalog", tabindex:0});
        let actionsAffichees;
        function remplir() {
          const liste = [...catalogueProjets(arbre(), false, true).values()];
          liste.sort((a,b) => court(a.p).localeCompare(court(b.p), "en"));
          const applis = new Set(liste.filter(({p}) => p.site).map(({p}) => texte(court(p))));
          const presents = new Set(liste.map(({p}) => p.id));
          const retires = new Set(liste.filter(q => masqueEntree(q) || archive(q.p)).map(({p}) => p.id));
          const destinations = new Map(liste.filter(({p}) => p.destination).map(({p}) => [p.destination, p]));
          const projetParAppli = new Map(), projetsRegroupes = new Set();
          for (const {p, sites: lies} of liste) {
            const appli = destinations.get(siteDuProjet[p.id]) ||
              lies?.find(site => presents.has(site.id) && texte(court(site)) === texte(court(p)));
            if (!appli) continue;
            projetParAppli.set(appli.id, p);
            if (appli.ouvrir || retires.has(appli.id) === retires.has(p.id)) projetsRegroupes.add(p.id);
          }
          const titreMasques = "Hidden apps";
          const grille = h("div", {class:"mp-contenu"});
          const masques = h("div", {class:"mp-contenu"});
          const mot = texte(champ.value.trim()), actions = [];
          for (const q of liste) {
            const {p} = q;
            if (projetsRegroupes.has(p.id)) continue;
            const retire = retires.has(p.id);
            const dossier = dossierDe(p), projet = projetParAppli.get(p.id) || q.projet?.p || (q.sites?.length ? p : null);
            const titres = [...titresDe(p), ...(projet ? titresDe(projet) : []), ...(q.sites || []).filter(s => retires.has(s.id) === retire).flatMap(titresDe),
              ...(q.enfants || []).flatMap(titresDe), dossier && nomDossier(dossier), retire && titreMasques];
            if (mot && !titres.some(t => t && texte(t).includes(mot))) continue;
            const b = noeud(q, true, true, projet);
            priseTiroir(b, q, projet);
            b.dataset.k = b.dataset.projet = p.id;
            // Les liens du menu peuvent changer sans modifier la tuile.
            actions.push([p.id, p.href, projet?.id, q.projet?.p.id, q.sites?.map(s => [s.id, s.nom, s.href])]);
            if (archive(p)) b.dataset.archive = p.id;
            delete b.dataset.atlas;
            b.className = "ui-btn projet-icone";
            b.removeAttribute("aria-label");
            if (p.site) b.setAttribute("aria-description", "Application");
            else if (applis.has(texte(court(p)))) {
              b.setAttribute("aria-description", "Project");
              b.querySelector(".embleme")?.append(txt("Project", "mp-badge"));
            }
            (retire ? masques : grille).append(b);
          }
          const blocs = [];
          if (grille.childElementCount) blocs.push(grille);
          if (masques.childElementCount) blocs.push(h("section", {"aria-labelledby":"mp-masques"},
            h("h3", {id:"mp-masques"}, titreMasques), masques));
          if (!blocs.length) blocs.push(h("p", {}, "No results"));
          const cle = JSON.stringify(actions);
          if (actionsAffichees === cle && contenu.children.length === blocs.length &&
              blocs.every((bloc, i) => bloc.isEqualNode(contenu.children[i]))) return;
          actionsAffichees = cle;
          const haut = contenu.scrollTop;
          COMMUN.gardeFocus(contenu, () => contenu.replaceChildren(...blocs));
          contenu.scrollTop = haut;
        }
        champ.oninput = () => { remplir(); contenu.scrollTop = 0; };
        champ.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); contenu.querySelector(".projet-icone")?.click(); } };
        remplir();
        ouvrirMenu("mp-tiroir", entete, contenu);
        remplissageTiroir = remplir;
      }
      if (!mot) {
        const widget = h("div", {class:"atlas-groupe mp-jour"}, h("div",{},heure,jour));
        if (triActif) {
          const choix = [...choixIcones].map(id => simples.find(q => q.p.id === id)).filter(Boolean);
          const action = () => {
            if (choix.length === 1) return reglerIcone(choix[0].p);
            if (choix.length > 1) {
              const {cases, colonnes} = grilles[0];
              for (const {q, cellule: [x,y]} of cases) tri["grille:" + q.p.id] = y * colonnes + x;
              grouper(choix.slice(1), choix[0], caseDe(choix[0].p));
            }
          };
          if (choix.length) widget.append(btn(choix.length > 1 ? "Group" : "Edit", action, "mp-direct", {},
            txt(choix.length + (choix.length > 1 ? " icons" : " icon"), "mp-suite")));
        } else if (premiers.length || actifs.length) widget.append(btn(n ? n + " in progress" : "Activity", () => naviguer(haut + 14 - debutActivite), "mp-direct", {}, txt("My projects ↓","mp-suite")));
        y += poser(widget, gauche, y, largeur).h + intervalle;
      }
      // Les branches d’un projet ouvert : agents, idées et résultats, décisions, commandes. Tout le reste descend d’autant.
      function branches(q, x, y, large, sx, sy) {
        const u = x + 10, g = x + 26, dispo = large - 26, coude = sy + intervalle / 2;
        ligne(sx, sy, sx, coude); ligne(sx, coude, u, coude);
        let fin = coude;
        y += intervalle / 2;
        for (const { genre, items } of rameaux(q)) {
          const mini = genre === "carte" ? 300 : genre === "pole" ? (mobile ? 140 : 180) : dispo;
          const cols = Math.max(1, Math.floor((dispo + intervalle) / (mini + intervalle))), w = (dispo - (cols - 1) * intervalle) / cols;
          for (let i = 0; i < items.length; i += cols) {
            const rangee = items.slice(i, i + cols).map((b, j) => poser(b, g + j * (w + intervalle), y, w));
            const hauteur = Math.max(...rangee.map(n => n.h));
            if (genre === "fiche") contenuIci.haut = contenuIci.el.offsetHeight; // elle garde sa hauteur propre, qui peut changer
            else for (const n of rangee) { n.b.style.minHeight = hauteur + "px"; n.h = hauteur; }
            if (genre !== "commande") { fin = y + hauteur / 2; ligne(u, fin, rangee.at(-1).x + 10, fin); }
            y += hauteur + intervalle;
          }
        }
        ligne(u, coude, u, fin);
        return y + intervalle;
      }
      function entrer(q) {
        const { p, hors, jobs } = q;
        if (hors) return jobs.length > 1 ? basculerAgents(q) : basculerTache(jobs[0].id);
        basculerProjet(p);
      }
      function noeud(q, icone, depuisTiroir = false, projet = null) {
        const p = q.p, editer = triActif && !depuisTiroir && (icone || !mot);
        const projetAccueil = !depuisTiroir && projetDe(q);
        const defaut = !q.recent && (icone || !aWidget(q)) && (!icone || !projetAccueil) && (destinationApp(q, depuisTiroir) || (p.ouvrir && p));
        const {direct, menu} = editer ? {} : icone ? ouvertureIcone(q, defaut) : {direct: defaut};
        const app = direct?.href, choix = icone && !editer && !direct && (projetAccueil || menu);
        const ouvrir = () => {
          if (editer) {
            if (!icone) return b.closest("[data-taille-carte]")?.querySelector("[data-options-carte]").click();
            if (!q.hors) return reglerIcone(p, q.projet?.p);
          }
          if (choix && depuisTiroir) return menuApplication(b, q, projet || projetDe(q), basculeAccueil(q, projet));
          if (choix) return optionsIcone(b, q);
          if (depuisTiroir) dialogue.close();
          if (direct?.ouvrir) return direct.ouvrir();
          if (depuisTiroir || q.projet || !icone && !mot && !q.hors && !q.p.site && aWidget(q))
            return toile.ficheProjet(q.projet?.p.id || p.id);
          entrer(q);
        };
        const b = h(app ? "a" : "button", {
          class: "ui-btn carte-noeud carte-point atlas-projet" + (editer ? " mp-editable" : ""), "data-atlas": p.id, "data-app": p.site,
          "data-grand": grand(p) ? "" : null,
          "data-ouverture-directe": icone && direct ? "" : null,
          "aria-haspopup": choix || !icone && (editer || !mot && !q.hors && !q.p.site && aWidget(q)) ? "dialog" : null,
          "aria-expanded": app || choix || q.hors || p.site || editer ? null : String(estIci(q)),
          ...(app ? {...adresseApp(direct), ...(depuisTiroir ? {click: () => dialogue.close()} : {})} :
            {type: "button", click: ouvrir})
        }, icone ? txt(court(p), "mp-nom") : court(p));
        if (p.site) {
          etatFenetre(b, direct);
          b.prepend(embleme(p));
          b.title = p.alias[1];
          if (icone) { b.classList.add("projet-icone"); b.setAttribute("aria-label", court(p)); }
          else if (!p.ouvrir) b.append(h("small", {"aria-hidden": true}, "↗"));
          return b;
        }
        b.style.setProperty("--ton", "var(--lavande)");
        if (!q.hors) b.prepend(embleme(q.p));
        if (q.hors) b.prepend(txt(q.p.type === "topic" ? "Topic" : "No project", "atlas-type"));
        else if (!q.recent && !depuisTiroir) aChoisir(b, q.p);
        if (q.jobs.length && !q.recent && !depuisTiroir) {
          const vit = q.jobs.some(c => !c.doute);
          b.append(h("span", {class: "avance-etat"}, point(vit ? "travaille" : "file"), vit ? "In progress" : "To confirm"));
        }
        if (icone) enIcone(b, q.p);
        return b;
      }
      let debutActivite;
      const cartesActivite = [];
      const couloir = 48, colsCartes = mobile ? 1 : Math.max(1, Math.min(3, Math.floor((largeur + couloir) / (280 + couloir))));
      const wTaches = mobile ? Math.min(W - marge - couloir - 20, 420) : (largeur - (colsCartes - 1) * couloir) / colsCartes;
      const cartesAutomatiques = [...premiers, ...vue.filter(q => !q.recent && (q.jobs.length || estIci(q)))];
      function casesCarte(n, g, taille = tri[tailleCarte(n.q)] || 0) {
        const standard = mobile ? Math.max(2, g.colonnes - 1) : Math.max(3, Math.round(g.colonnes / 3));
        const span = Math.min(g.colonnes, taille === 1 ? standard * 2 : taille === -1 ? Math.max(2, standard - 1) : standard);
        const [w, hauteurCarte] = Array.isArray(taille) ? pixelsTaille(g, taille) : [span * g.pas - g.ecart, 0];
        const style = n.b.style, avant = [style.width, style.height, style.minHeight];
        const avaitDimensions = n.b.hasAttribute("data-dimensions-carte");
        style.minHeight = "";
        appliquerTailleCarte(n.b, w, hauteurCarte);
        const h = n.b.offsetHeight;
        [style.width, style.height, style.minHeight] = avant;
        n.b.toggleAttribute("data-dimensions-carte", avaitDimensions);
        const taches = n.taches || [], hauteur = taches.reduce((s, t) => s + t.h + intervalle, -intervalle);
        const emprise = Math.ceil((w + (taches.length ? couloir + wTaches : 0) + g.ecart) / g.pas - 0.01); // l’arrondi flottant ne prend pas une case de plus
        const lignes = Math.max(1, Math.ceil((Math.max(h, hauteur) + g.ecart) / g.ligne));
        return {...n, w, h, lignes, emprise};
      }
      function branche(g, x, y, u, v) {
        const m = x + couloir / 2, r = Math.min(10, Math.abs(v - y) / 2), s = Math.sign(v - y);
        g.append(
          svg("path", { d: `M${x} ${y}H${m - r}Q${m} ${y} ${m} ${y + s * r}V${v - s * r}Q${m} ${v} ${m + r} ${v}H${u}`, fill: "none", stroke: "var(--pale)", "stroke-width": "var(--e-fort)" }),
          svg("circle", { cx: u, cy: v, r: 4, fill: "var(--pale)" }));
      }
      function tachesDe(q, w) {
        if (!q.jobs.length) return [];
        const seul = q.jobs.length === 1, tete = seul ? [] : [agents(q)], ouvert = seul || agentsIci === q.p.id;
        return [...tete, ...(ouvert ? q.jobs.map(c => tache(c, q.p)) : [])].map(b => poser(b, 0, 0, w));
      }
      function carteActivite(q, taille) {
        const b = noeud(q);
        if (mot && (q.hors || q.p.site)) return b;
        const avance = q.recent ? avancee(q) : null;
        const app = avance ? raccourciApp(q) : null;
        const appSecondaire = avance?.lien && !memeDestination(avance.lien, app?.href) ? app : null;
        const options = optionsProjet(q.p, !estIci(q), !mot, q.hors || q.p.site, appSecondaire);
        const carte = avance ? vedette(b, q, options, avance, app) :
          h("div", {class:"mp-projet-ligne"}, b, h("div", {class:"ui-gestes"}, options));
        if (!mot) {
          b.draggable = false;
          b.dataset.rameau = "carte-" + q.p.id;
          options.dataset.optionsCarte = "";
          options.dataset.rameau = "options-" + q.p.id;
          options.setAttribute("aria-haspopup", "dialog");
          clavierMenu(b, () => options.click());
          if (triActif) {
            const nom = "Redimensionner · " + court(q.p);
            const toucher = btn(dessin("taille"), null, "icone calme mp-taille", {
              title: nom, "aria-label": nom, "aria-keyshortcuts": "ArrowUp ArrowDown ArrowLeft ArrowRight",
              "data-rameau": "taille-" + q.p.id,
              keydown: e => {
                const g = grilles[0];
                const pas = {ArrowUp:[0,-g.ligne], ArrowDown:[0,g.ligne], ArrowLeft:[-g.pas,0], ArrowRight:[g.pas,0]}[e.key];
                if (!pas || e.altKey || e.metaKey || e.ctrlKey) return;
                e.preventDefault();
                const n = cartesActivite.find(n => n.q === q);
                const geste = redimensionnerCarte(n, g, 0, 0);
                geste.suivre(...pas);
                geste.finir(true);
              },
            });
            carte.append(toucher);
            b.setAttribute("aria-keyshortcuts", "ArrowUp ArrowDown ArrowLeft ArrowRight");
            b.addEventListener("keydown", e => {
              if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
              const pas = {ArrowUp: [0,-1], ArrowLeft: [-1,0], ArrowDown: [0,1], ArrowRight: [1,0]}[e.key];
              if (!pas) return;
              e.preventDefault();
              const g = grilles[0], n = cartesActivite.find(n => n.q === q);
              const widget = n.cellule ? n : g.dimensionner(n);
              const [x, y] = n.cellule || cibleGrille(g, n.x, n.y);
              const plan = planDepot(g, new Map([[widget, [borneCase(x + pas[0]), borneCase(y + pas[1])]]]));
              sauverCases(g, plan);
              sauver("Card moved");
            });
          }
          carte.dataset.tailleCarte = Array.isArray(taille) ? "" : taille;
        }
        return carte;
      }
      function activite() {
        debutActivite = y;
        // Les tâches gardent leur colonne. Une carte large prend une case de plus quand il y a de la place.
        const cols = colsCartes, w = wTaches, rangees = [];
        const projets = mot ? cartesAutomatiques : cartesAutomatiques.filter(q => !aWidget(q));
        const rangs = new Map((tri.ordreCartes || []).map((id, i) => [id, i]));
        const rang = q => rangs.get(q.p.id) ?? Infinity;
        const personnalise = !mot && projets.some(q => rangs.has(q.p.id));
        if (personnalise) projets.sort((a, b) => rang(a) - rang(b));
        let libres = 0;
        for (const q of projets) {
          const reglee = mot ? 0 : tri[tailleCarte(q)] || 0;
          const taille = Array.isArray(reglee) ? pixelsTaille(grilles[0], reglee) : reglee;
          const colonneTaches = Number(!mobile && !!q.jobs.length);
          const standard = taille === 1 ? Math.min(2, cols - colonneTaches) : 1;
          if (standard + colonneTaches > libres || !personnalise && q.recent !== rangees.at(-1)[0].q.recent) { rangees.push([]); libres = cols; }
          const large = Array.isArray(taille) ? taille[0]
            : taille === -1 ? w * 0.9 : mobile && taille === 1 ? largeur : standard * (w + couloir) - couloir;
          const span = Array.isArray(taille) ? Math.min(libres - colonneTaches, Math.ceil((large + couloir) / (w + couloir))) : standard;
          rangees.at(-1).push({q, taille, large, span, col:cols - libres, x:gauche + (cols - libres) * (w + couloir)});
          libres -= span + colonneTaches;
        }
        const bas = Array(cols + 1).fill(y); // où chaque colonne redevient libre
        for (const rangee of rangees) {
          const cartes = rangee.map(({q, x, large, taille}) => {
            const carte = carteActivite(q, taille);
            appliquerTailleCarte(carte, large, Array.isArray(taille) ? taille[1] : 0);
            const n = poser(carte, x, y, large);
            if (!mot) {
              Object.assign(n, {carte:true, q});
              cartesActivite.push(n);
            }
            return n;
          });
          const hauteur = Math.max(...cartes.map(n => n.h));
          // Un fil part du milieu de sa carte : sa colonne de droite doit être libre à cette hauteur, il ne croise alors aucun autre groupe.
          y = Math.max(y, ...rangee.map(({ q, col, span }) => Math.max(...bas.slice(col, col + span), q.jobs.length ? bas[col + span] - hauteur / 2 : 0)));
          rangee.forEach(({ q, col, x, large, span }, i) => {
            const n = cartes[i];
            if (!n.b.hasAttribute("data-dimensions-carte")) {
              n.b.style.minHeight = hauteur + "px";
              n.h = hauteur;
            }
            const milieu = y + n.h / 2;
            n.y = y;
            bas.fill(y + hauteur + intervalle, col, col + span);
            if (!q.jobs.length) return;
            const groupe = n.taches = tachesDe(q, w);
            n.trait = svg("g", {});
            traits.append(n.trait);
            const total = groupe.reduce((t, n) => t + n.h + intervalle, -intervalle);
            let suite = Math.max(bas[col + span], Math.min(milieu - total / 2, y + hauteur - total));
            groupe.forEach((t, k) => {
              t.x = x + large + couloir;
              t.y = suite;
              const v = suite + t.h / 2;
              if (groupe.length === 1) branche(n.trait, x + large, Math.min(Math.max(v, y + 20), y + n.h - 20), t.x - 5, v);
              else if (k) branche(n.trait, x + large, milieu, t.x - 5, v);
              suite += t.h + intervalle;
            });
            bas[col + span] = Math.max(suite, milieu + intervalle);
          });
          const i = rangee.findIndex(({ q }) => estIci(q)), pied = y + hauteur;
          y = pied + intervalle;
          if (i >= 0) {
            const milieu = cartes[i].x + cartes[i].w / 2, fond = Math.max(y, ...bas);
            ligne(milieu, pied, milieu, fond - intervalle);
            y = branches(rangee[i].q, gauche, fond, largeur, milieu, fond - intervalle);
            bas.fill(y);
          }
        }
        y = Math.max(y, ...bas);
        if (rangees.length) y += intervalle;
      }
      function poserWidgets(grille) {
        for (const q of vue.filter(q => aWidget(q) && !masque(q.p))) {
          const taille = tri[tailleCarte(q)] || 0;
          const n = poser(carteActivite(q, taille), 0, 0, 0, true);
          Object.assign(n, {carte:true, q, taches:tachesDe(q, wTaches), trait:svg("g", {})});
          Object.assign(n, casesCarte(n, grille));
          appliquerTailleCarte(n.b, n.w, Array.isArray(taille) ? n.h : 0);
          n.b.dataset.widget = "";
          traits.append(n.trait);
          grille.widgets.push(n);
          cartesActivite.push(n);
        }
      }
      function placerWidget(n, x, y) {
        let v = y;
        for (const [i, t] of n.taches.entries()) {
          t.x = x + n.w + couloir;
          t.y = v;
          v += t.h + intervalle;
          if (i || n.taches.length === 1) {
            const milieu = t.y + t.h / 2;
            branche(n.trait, x + n.w, Math.min(y + n.h - 12, milieu), t.x - 5, milieu);
          }
        }
      }
      // Un seul accueil : les rubriques servent à la recherche, jamais à couper la grille.
      const grilles = [];
      const colonnes = Math.max(1, Math.floor((largeur + ecart) / (mobile ? 82 : 118))), pas = (largeur + ecart) / colonnes;
      if (anciennesCases.length) {
        const anciennesColonnes = Math.max(colonnes, ...anciennesCases.map(k => tri[k][0] + 1));
        for (const k of anciennesCases.splice(0)) {
          const [x, y] = tri[k];
          tri[k] = x + y * anciennesColonnes;
        }
        triSauve = JSON.stringify(tri);
        if (avaitTri) initial = JSON.parse(triSauve);
        queueMicrotask(lireTriVisible);
      }
      const minimum = Math.ceil(COMMUN.jeton("f55") + COMMUN.jeton("f13") + 2 * COMMUN.jeton("t-aide") *
        COMMUN.jeton("i-titre") + 3 * COMMUN.jeton("f3") + 2 * COMMUN.jeton("e-fin") + ecart);
      const espace = corps.clientHeight - y - 18;
      const ligneCase = mobile && !mot ? Math.max(minimum, Math.min(minimum + 18, Math.floor(espace / Math.max(1, Math.floor(espace / minimum))))) : minimum;
      const ranges = mot ? simples : dossiersIcones(simples);
      if (dossierOuvert) {
        const dossier = ranges.find(q => q.membres && q.p.id === dossierOuvert.id);
        if (dossier) {
          const panneau = contenuDossier(dossier);
          panneau.style.translate = dossierOuvert.panneau.style.translate;
          Object.assign(dossierOuvert, {panneau, membres:dossier.membres});
          monde.append(panneau);
        } else fermerDossier();
      }
      {
        const grille = {cases:[], widgets:[], colonnes, pas, ligne:ligneCase, debut:gauche, haut:y, ecart, premiereCase:mot ? 0 : 1, traitsAuto};
        grille.dimensionner = (n, taille) => casesCarte(n, grille, taille);
        if (!mot) poserWidgets(grille);
        if (!mot) {
          const logo = svg("svg", {viewBox:"0 0 24 24", "aria-hidden":true},
            svg("path", {d:window.QG_ICONES.grille}));
          const applis = btn(h("span", {class:"embleme"}, logo), tiroir, "carte-noeud carte-point atlas-projet projet-icone mp-case",
            {"data-atlas":":applis", draggable:false}, txt("Apps", "mp-nom"));
          applis.style.height = ligneCase - ecart + "px";
          poser(applis, gauche, y, pas - ecart);
        }
        const cases = ranges.map(q => {
          const b = q.membres ? boutonDossier(q) : noeud(q, true);
          b.classList.add("mp-case");
          b.draggable = false;
          clavierMenu(b, () => optionsIcone(b, q));
          b.ondragstart = e => e.preventDefault();
          if (triActif && !q.membres) {
            b.setAttribute("aria-label", court(q.p));
            b.title = court(q.p);
            b.setAttribute("aria-pressed", String(choixIcones.has(q.p.id)));
            if (choixIcones.has(q.p.id)) b.dataset.ordre = [...choixIcones].indexOf(q.p.id) + 1;
            b.addEventListener("click", e => {
              e.stopImmediatePropagation();
              if (!choixIcones.delete(q.p.id)) choixIcones.add(q.p.id);
              signature = null;
              actualiserAtlas();
            }, true);
          }
          const n = poser(b, 0, 0, pas - ecart, true);
          b.style.height = ligneCase - ecart + "px";
          return Object.assign(n, {q});
        });
        for (const n of cases) n.h = n.b.offsetHeight;
        grille.cases = cases;
        const icones = cases.map(n => {
          const rang = caseDe(n.q.p);
          return [n, Number.isInteger(rang) && rang > 0 ? [rang % colonnes, Math.floor(rang / colonnes)] : null];
        });
        const plan = mot ? new Map(cases.map((n, i) => [n, [i % colonnes, Math.floor(i / colonnes)]])) :
          planGrille(grille, [...grille.widgets.map(n => [n, caseWidget(grille, n.q)]), ...icones]);
        grilles.push(grille);
        depotAccueil = {grille, monde, ecart,
          visibles: new Set(vue.filter(q => !masqueEntree(q) && !archive(q.p)).map(q => q.p.id))};
        for (const [n, cellule] of plan) {
          n.cellule = cellule;
          [n.x, n.y] = pointGrille(grille, cellule);
          if (n.carte) placerWidget(n, n.x, n.y);
        }
        grille.bas = mot && !cases.length ? y : basGrille(grille, plan);
        y = grille.bas + ecart;
        const debutAuto = presents.length;
        activite();
        const tachesAutomatiques = new Set(cartesActivite.filter(n => !n.cellule).flatMap(n => n.taches || []));
        grille.automatiques = presents.slice(debutAuto).filter(n => !tachesAutomatiques.has(n));
        debutActivite = Math.min(debutActivite, ...grille.widgets.filter(n => dansGrille(grille, n.cellule)).map(n => n.y));
      }
      for (const n of presents) n.b.style.translate = `${n.x}px ${n.y}px`;
      gestesCarte(monde, presents, true, null, grilles);
      textes.disconnect();
      for (const t of monde.querySelectorAll(".avance-proposition")) { t.posee = t.offsetHeight; textes.observe(t); }
      // Une carte déposée au bord peut dépasser de l’écran. La restauration du focus
      // garde le clavier utilisable sans déplacer la caméra après le dépôt.
      restaureFocusAtlas = true;
      for (const k of ["atlas", "agents", "travail", "famille", "rameau", "geste"]) if (focus?.[k] && (k !== "atlas" || !focus.rameau))
        monde.querySelector(`[data-${k}="${CSS.escape(focus[k])}"]`)?.focus({ preventScroll: true });
      restaureFocusAtlas = false;
      champ?.focus({ preventScroll: true });
    }
    function actualiserAtlas() {
      if (!signal.aborted && !erreur && index && portefeuille && cadre.isConnected) {
        atelier();
        if (!defilement && dialogue.open) remplissageTiroir?.();
        if (tacheVoulue && arbre()) {
          const id = tacheVoulue;
          tacheVoulue = "";
          if (!window.QG_TOILE.tache(id)) panneau("Work finished", "Projects", h("p", {}, "Its conversation is still available in Chat."));
        }
      }
    }
    flux.addEventListener("change", actualiserAtlas, { signal });
    window.addEventListener("hqg-projects-change", () => relire(true), { signal });

    // Un projet s’ouvre sur place, un seul à la fois : la page et les autres projets restent là.
    const place = id => boucle.projet(id).place || ""; // choix de VJ : « epingle », « bas » (hors de la liste du haut) ou rien
    const toujoursEnHaut = q => !q.hors && !q.p.site && place(q.p.id) === "epingle";
    let enSuperposition = null, ouvertIci = "", agentsIci = "", tacheIci = "", poleIci = "", lectureIci = "";
    // Une fiche se déplie dans sa carte. Son contenu est gardé d’un relevé à l’autre : rien de ce qui est tapé ne se perd.
    let ficheIci = "", contenuIci = null;
    const champIci = () => contenuIci?.el.contains(document.activeElement) ? document.activeElement : null;
    const besoinDe = id => boucle.fiches(id).filter(f => f.phase === "besoin").sort((a, b) => (b.fini || 0) - (a.fini || 0))[0];
    // Sur le canevas, tout ce qui suit descend quand la fiche grandit (« Corriger », message d’erreur).
    const mesure = new ResizeObserver(() => {
      if (!contenuIci?.el.isConnected || contenuIci.el.offsetHeight === contenuIci.haut) return;
      signature = null;
      actualiserAtlas();
    });
    signal.addEventListener("abort", () => mesure.disconnect());
    function contenuFiche(f) {
      const cle = JSON.stringify(f);
      if (contenuIci?.id === f.id && (contenuIci.cle === cle || [...contenuIci.el.querySelectorAll("textarea")].some(c => c.value.trim()))) return contenuIci.el;
      const el = boucle.corps(f.id, r => {
        if (!r.ok || contenuIci?.id !== f.id) return;
        contenuIci = null;   // la fiche reste ouverte et dit ce que le geste a lancé
        actualiserAtlas();
      });
      mesure.disconnect();
      mesure.observe(el);
      contenuIci = {id: f.id, cle, el};
      return el;
    }
    const aArbre = p => !!p && (p.arbre?.ouverte || p.id === "god-pause-maquette");
    const projetIci = () => index?.projets.find(p => p.id === ouvertIci);
    const cleIci = () => [agentsIci, tacheIci, index.projets.map(p => [boucle.aChoisir(p.id).length, place(p.id)]), ouvertIci && [ouvertIci, poleIci, lectureIci, ficheIci, boucle.projet(ouvertIci),
      boucle.fiches(ouvertIci).map(f => f.id === ficheIci ? f : [f.id, f.phase, f.file, f.quoi]), lectureIci === "lu" && [d.revision, valeurs(points).map(p => p.etat)]]];
    async function lireIci() {
      const id = ouvertIci;
      if (!aArbre(projetIci())) return;
      const cible = id === "god-pause-maquette" ? undefined : id;
      try {
        const lu = await lireProjet(cible);
        if (signal.aborted || !portefeuille || ouvertIci !== id) return;
        [d, points, rep] = lu;
        projet = cible;
        lectureIci = "lu";
      } catch {
        if (ouvertIci === id && lectureIci !== "lu") lectureIci = "echec";
      }
    }
    // Refermer ce qui est plus haut ne doit pas faire sauter ce qu’on touche.
    function sansSaut(attribut, id, changer) {
      const haut = () => corps.querySelector(`[data-${attribut}="${CSS.escape(id)}"]`)?.getBoundingClientRect().top;
      const avant = haut();
      changer();
      actualiserAtlas();
      const ecart = haut() - avant;
      if (Math.abs(ecart) > 1) {
        if (position) { position = [position[0], Math.min(position[1] - ecart, Math.max(position[1], 0)), position[2]]; signature = null; atelier(); }
      }
    }
    function deplier(p) {
      poleIci = "";
      lectureIci = aArbre(p) ? "lecture" : "";
      ouvertIci = p.id;
      ficheIci = besoinDe(p.id)?.id || ""; // l’action annoncée sur la carte s’ouvre avec elle
      lireIci().then(actualiserAtlas);
    }
    function basculerProjet(p) {
      if (ouvertIci !== p.id) window.QG_REPRISE?.projet(p.id, court(p));
      sansSaut("atlas", p.id, () => { if (ouvertIci === p.id) ouvertIci = ficheIci = ""; else deplier(p); });
    }
    // Une tâche se déplie dans sa carte, une seule à la fois.
    const basculerAgents = q => sansSaut("agents", q.p.id, () => { agentsIci = agentsIci === q.p.id ? "" : q.p.id; });
    const basculerTache = id => sansSaut("travail", id, () => { tacheIci = tacheIci === id ? "" : id; });
    function aChoisir(b, p) {
      const n = boucle.aChoisir(p.id).length;
      if (n) b.append(h("span", {class: "atlas-choix"}, point("decider"), String(n), txt(" to choose", "carte-lecteur")));
    }
    const commande = (p, contenu, geste, nom, plus, cle = geste) => btn(contenu[0], async e => {
      const b = e.currentTarget;
      b.disabled = true;
      const r = await boucle.geste(geste, {projet: p.id, ...plus});
      // Le résultat se voit sur la carte : seul un échec ouvre un message.
      if (r && !r.ok) panneau(r.texte, nomProjet(p));
      if (b.isConnected) b.disabled = false;
    }, "", {"data-rameau": cle + "-" + p.id, "aria-label": nom, title: nom}, contenu[1]);
    const placerProjet = (projet, place) => boucle.geste("boucle_placer", {projet, place});
    function affichageProjet(id, fermer, avecTitre = true) {
      const pret = boucle.pret();
      const choix = choixHaut(pret ? place(id) : null, place => placerProjet(id, place), fermer, avecTitre);
      if (!pret) lireAffichage(RELAIS, id, choix);
      return choix;
    }
    function editerFicheHermes(p) {
      const objectif = h("textarea", {rows: 3, maxlength: 1200});
      const suite = h("textarea", {rows: 3, maxlength: 1200});
      objectif.value = p.objectif || "";
      suite.value = p.prochaine_etape || "";
      const message = h("p", {role: "status"});
      const valider = btn("Save", async () => {
        valider.disabled = true;
        message.textContent = "";
        try {
          const reponse = await fetch(RELAIS + "/cap", {
            method: "POST",
            body: JSON.stringify({action: "regler_projet", projet: p.id,
              objectif: objectif.value.trim(), prochaine_etape: suite.value.trim()}),
          });
          const resultat = await reponse.json();
          if (!reponse.ok) throw Error(resultat.erreur || "Could not save the project details.");
          p.objectif = resultat.projet.objective || "";
          p.prochaine_etape = resultat.projet.next_step || "";
          signature = null;
          actualiserAtlas();
          message.textContent = "Project details saved.";
        } catch (erreur) {
          message.textContent = erreur.message;
        } finally {
          valider.disabled = false;
        }
      });
      panneau("Project details", court(p), h("label", {}, "Goal", objectif),
        h("label", {}, "Next step", suite), valider, message);
    }
    function actionsProjet(p, fermer) {
      if (window.QG_HERMES) return [option("dossier", "Edit project details", () => {
        fermer();
        editerFicheHermes(p);
      }), option("lienExterne", "App link", () => {
        fermer();
        const champ = h("input", {type: "url", value: p.url || "", placeholder: "https://…"});
        const message = h("p", {role: "status"});
        const valider = btn("Save", async () => {
          valider.disabled = true;
          try {
            const reponse = await fetch(RELAIS + "/cap", {
              method: "POST",
              body: JSON.stringify({action: "regler_projet", projet: p.id, url: champ.value.trim() || null}),
            });
            const resultat = await reponse.json();
            if (!reponse.ok) throw Error(resultat.erreur || "Could not save this link.");
            location.reload();
          } catch (erreur) {
            message.textContent = erreur.message;
            valider.disabled = false;
          }
        });
        panneau("App link", court(p), h("label", {}, "App URL", champ), valider, message);
      })];
      const etat = boucle.projet(p.id);
      const nom = etat.pause ? "Resume ideas" : "Pause ideas";
      const pause = commande(p, [dessin(etat.pause ? "reprendre" : "pause"), h("span", {}, nom)], etat.pause ? "boucle_reprendre" : "boucle_pause", nom + " · " + court(p));
      pause.addEventListener("click", fermer);
      return [pause, option("taches", "Tasks and history", () => { fermer(); dialogue.close(); detailProjet(p); })];
    }
    function optionsProjet(p, voir = false, carte = false, seulementCarte = false, app = null) {
      const ouvrir = e => {
        const fermer = () => menu.close();
        const placement = seulementCarte ? null : affichageProjet(p.id, fermer, !carte).groupe;
        const ouvrirApp = app?.href ? "Open app" : "Open phone";
        const menu = menuDepuis(e.currentTarget, cadre, court(p),
          voir && ficheUtile(p) ? option("dossier", "View project", () => { fermer(); toile.ficheProjet(p.id); }) : null,
          lienApplication(app, [dessin("lienExterne"), txt(ouvrirApp)], "calme", ouvrirApp, fermer),
          carte && option("reglage", "Edit canvas", () => { fermer(); toile.modifier(true); }),
          carte && placement ? h("details", {class:"ui-sous-menu"},
            h("summary", {class:"ui-btn calme"}, dessin("epingle"), "At the top of projects", dessin("apres")), placement) : placement,
          ...(!seulementCarte ? actionsProjet(p, fermer) : []));
      };
      const menu = ico("Project options · " + court(p), "actions", ouvrir);
      menu.dataset.rameau = "options-" + p.id;
      menu.setAttribute("aria-haspopup", "dialog");
      return menu;
    }
    function lancements({p, sites, recent}, pictos = false) {
      const raccourci = recent ? raccourciApp({p, sites}) : null;
      const liens = (sites || []).filter(s => s !== raccourci).map(s => {
        const nom = sites.length === 1 ? "Open app" : "Open " + s.nom;
        return pictos ? h("a", {class: "ui-btn icone calme", "aria-label": nom, title: nom, ...adresseApp(s)},
          dessin("lienExterne"), txt(nom)) :
          h("a", {class: "ui-btn", ...adresseApp(s)}, nom, dessin("ouvrir"));
      });
      if (p.id === "god-pause-maquette" && !raccourci) liens.push(pictos ? option("mobile", "Open phone", ouvrirTelephone) : btn("Open phone", ouvrirTelephone, "fort"));
      if (p.id === "astro") liens.push(pictos ? ico("Run a calculation", "calcul", ouvrirCalcul, "Run a calculation") : btn("Run a calculation", ouvrirCalcul, "fort"));
      if (window.QG_HERMES) {
        if (/^https?:\/\//i.test(p.url || "") && !(sites || []).some(s => s.href === p.url)) {
          liens.unshift(h("a", {class: "ui-btn calme", href: p.url, target: "_blank", rel: "noopener noreferrer"},
            dessin("lienExterne"), "Open app"));
        }
        const conversation = (id, icone, titre) => {
          const href = "#lanceur/" + id;
          const lien = h("a", {class: "ui-btn calme", href}, dessin(icone), titre);
          lien.addEventListener("click", e => {
            if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            dialogue.close();
            window.COCKPIT.aller("lanceur", { conversation: id });
          });
          return lien;
        };
        if (!pictos && p.repertoire) liens.push(conversation(
          "projet:" + encodeURIComponent(p.id), "plus", "New conversation"));
        for (const session of (p.conversations || []).slice(0, pictos ? 1 : 4)) {
          liens.push(conversation(encodeURIComponent(session.id), "ouvrir", session.titre));
        }
        if (!pictos && !p.site && window.QG_PROJETS_HERMES) liens.push(btn("Project tree", () => {
          dialogue.close();
          window.QG_PROJETS_HERMES.ouvrir(p.id);
        }, "calme", {"aria-haspopup": "dialog"}));
      }
      return liens;
    }
    function rameaux({p, recent, sites, enfants}) {
      const rameau = (ton, etat, titre, action, id) => {
        const b = btn(h("span", {class: "atlas-tete"}, h("span", {}, point(ton), etat)), action, "carte-noeud carte-point rameau", {"data-ton": ton, "data-rameau": id});
        b.append(txt(titre, "atlas-intitule"));
        return b;
      };
      const carteFiche = f => {
        const ouvert = ficheIci === f.id;
        const b = rameau(boucle.ton(f), boucle.libelle(f), f.quoi, () => sansSaut("rameau", f.id, () => { ficheIci = ouvert ? "" : f.id; }), f.id);
        b.setAttribute("aria-expanded", String(ouvert));
        return ouvert ? h("div", {class: "rameau-ouvert", "data-ton": boucle.ton(f)}, b, contenuFiche(f)) : b;
      };
      const rang = ["besoin", "choisir", "cours", "verif", "prepare", "attente", "resultat"];
      let choix = 0; // Trois idées à la fois ; la suivante arrive quand une est tranchée.
      const cartes = boucle.fiches(p.id).filter(f => f.phase !== "choisir" || choix++ < 3).sort((a, b) => rang.indexOf(boucle.rangDe(a)) - rang.indexOf(boucle.rangDe(b)) || (b.fini || 0) - (a.fini || 0)).slice(0, 9)
        .map(carteFiche);
      const groupes = [], poles = [], feuilles = [];
      if (window.QG_HERMES && (p.objectif || p.prochaine_etape)) {
        const champs = [["Goal", p.objectif], ["Next step", p.prochaine_etape]];
        groupes.push({genre: "fiche", items: [h("dl", {class: "rameau-note"},
          ...champs.filter(([, valeur]) => valeur).flatMap(([nom, valeur]) =>
            [h("dt", {}, nom), h("dd", {}, valeur)]))]});
      }
      if (enfants?.length) {
        const boutons = enfants.map(e => btn(court(e), () => toile.ficheProjet(e.id), "calme", {"data-sous-projet": e.id}));
        groupes.push({genre: "commande", items: [h("div", {class: "ui-outils atlas-sites", role: "group", "aria-label": "Related projects"}, ...boutons)]});
      }
      const acces = lancements({p, sites, recent});
      if (acces.length) groupes.unshift({genre: "commande", items: [h("div", {class: "ui-outils atlas-sites", role: "group", "aria-label": "Project links"}, ...acces, recent ? null : optionsProjet(p))]});
      if (lectureIci === "lu") {
        const visibles = valeurs(points).filter(x => actif(x) && x.id !== "mil-" + x.pole && !x.option);
        cartes.push(...visibles.filter(aToi).map(x => rameau("decider", "To decide", x.titre, () => ouvrirPoint(x.id), x.id)));
        cles(rep.aspects).forEach((k, i) => {
          const lot = visibles.filter(x => x.pole === k);
          if (!lot.length) return;
          const b = btn(svg("svg", { viewBox: "0 0 24 24", "aria-hidden": true }, svg("path", { d: dessins[i] })),
            () => { poleIci = poleIci === k ? "" : k; actualiserAtlas(); }, "carte-noeud carte-point rameau rameau-pole",
            { "data-rameau": "pole-" + k, "aria-expanded": String(poleIci === k) });
          b.style.setProperty("--ton", palettes[i]);
          b.append(txt(aspect(k)), h("small", {}, lot.filter(fait).length + "/" + lot.length));
          poles.push(b);
          if (poleIci === k) feuilles.push(...lot.sort((a, b) => fait(a) - fait(b) || ordre(a) - ordre(b)).map(x =>
            rameau(fait(x) ? "fait" : aToi(x) ? "decider" : val(x) === "actif" ? "travaille" : "file", titreEtat(x), x.titre, () => ouvrirPoint(x.id), x.id)));
        });
      } else if (lectureIci) cartes.push(h("p", {class: "rameau-note", role: "status"}, lectureIci === "echec" ? "Could not load branches." : "Loading branches…"));
      const depliee = cartes.findIndex(c => c.classList.contains("rameau-ouvert"));
      const lots = depliee < 0 ? [["carte", cartes]] : [["carte", cartes.slice(0, depliee)], ["fiche", [cartes[depliee]]], ["carte", cartes.slice(depliee + 1)]];
      for (const [genre, items] of lots) if (items.length) groupes.push({genre, items});
      if (poles.length) groupes.push({genre: "pole", items: poles});
      if (feuilles.length) groupes.push({genre: "carte", items: feuilles});
      const etat = boucle.projet(p.id), id = p.id === "god-pause-maquette" ? "pilote" : p.id;
      const proposer = window.QG_HERMES || etat.pause ? null : commande(p, [dessin("plus"), etat.demande ? "In preparation" : "Ideas"], "boucle_proposer",
        etat.demande ? "Preparing ideas" : "Suggest more ideas");
      if (etat.demande && proposer) proposer.disabled = true;
      const grand = aArbre(p) ? h("a", {href: "/activite?carte=" + encodeURIComponent(id), class: "ui-btn icone calme", "aria-label": "Expand view", title: "Expand view"}, dessin("ouvrir")) : null;
      const actions = [proposer, !window.QG_HERMES && (recent || acces.length) ? null : optionsProjet(p), grand].filter(Boolean);
      if (actions.length) groupes.push({genre: "commande", items: [h("div", {class: "ui-outils", role: "group", "aria-label": "Project actions"}, ...actions)]});
      return groupes;
    }
    function detailProjet(p) {
      p = index.projets.find(q => q.id === p.id) || p;
      scroll = corps.scrollTop;
      const zone = h("div", {class: "commande-projet", "data-commande": p.id});
      function actions() {
        zone.replaceChildren();
        if (p.arbre?.ouverte || p.id === "god-pause-maquette" || p.id === d?.projet) {
          const id = p.id === "god-pause-maquette" ? "pilote" : p.id;
          zone.append(lien("Expand view", "/activite?carte=" + encodeURIComponent(id)));
        }
        if (p.arbre) {
          const commande = h("div", {});
          zone.append(commande);
          commandeCarte(p, commande);
        }
      }
      zone.addEventListener("etat", actions);
      actions();
      const cs = [...p.cartes].sort((a, b) => Number(a.statut === "done") - Number(b.statut === "done") || b.date - a.date);
      const etats = {done: "Done in Kanban", question: "Question", blocked: "Blocked", incertain: "Needs verification", actif: "In progress", review: "In review"};
      panneau(nomProjet(p), "Projects", zone, ...cs.map(c => h("p", {}, sous((etats[c.statut] || "In Kanban") + " · " + date(c.date)), c.titre)),
        !cs.length ? h("p", {}, p.piste || "No linked tasks.") : null);
    }
    function commandeCarte(p, zone) {
      const { phase, generation, ouverte } = p.arbre;
      const enCours = ["lecture", "attente"].includes(phase);
      const nom = phase === "echec" ? "Resume" : ouverte ? "Refresh" : "Create card";
      const etat = h("span", { role: "status" });
      const lancer = btn(nom, async () => {
        if (lancer.disabled) return;
        lancer.disabled = true;
        etat.textContent = "Envoi…";
        try {
          p.arbre = await poster({ geste: "creer", projet: p.id, generation });
          if (zone.isConnected) zone.parentElement.dispatchEvent(new Event("etat"));
        } catch {
          etat.textContent = "Request unverified.";
          lancer.disabled = false;
          lancer.textContent = "Retry";
        }
      }, "", { "data-creer": p.id, "aria-label": nom + " · " + p.nom });
      zone.replaceChildren(etat);
      if (!enCours) {
        if (phase === "echec") etat.textContent = "Loading interrupted.";
        zone.append(lancer);
        return;
      }
      etat.textContent = phase === "attente" ? "Waiting to load…" : ouverte ? "Card available · updating…" : "Loading sources…";
      suivre();
    }
    let prochainSuivi;
    function suivre() {
      if (prochainSuivi || signal.aborted) return;
      prochainSuivi = setTimeout(async () => {
        prochainSuivi = null;
        if (!portefeuille || signal.aborted) return;
        try {
          const u = await lire("accueil");
          if (!portefeuille || signal.aborted) return;
          for (const p of index.projets) {
            const etat = u.projets.find((q) => q.id === p.id)?.arbre;
            if (!etat || !["lecture", "attente"].includes(p.arbre?.phase)) continue;
            p.arbre = etat;
            const zone = fiche.querySelector(`[data-commande="${CSS.escape(p.id)}"]`);
            if (zone) zone.dispatchEvent(new Event("etat"));
            else if (["lecture", "attente"].includes(etat.phase)) suivre();
          }
        } catch {
          suivre();
        }
      }, 4500);
    }
    function embleme(p) {
      const brand = window.QG_PROJECT_BRAND?.(p.url || p.href);
      if (brand) return h("span", { class: "embleme", "data-qg-brand": brand, "aria-hidden": true });
      if (p.site) return h("span", { class: "embleme" }, p.image());
      const logo = window.LOGOS?.[p.id];
      if (logo) {
        const etiquette = h("span", { class: "embleme embleme-logo", "aria-hidden": true });
        etiquette.style.backgroundImage = 'url("data:image/webp;base64,' + logo + '")';
        return etiquette;
      }
      const mots = court(p).match(/[\p{L}\p{N}]+/gu) || ["?"];
      const sigle = mots.length > 1 ? mots[0][0] + mots[1][0] : mots[0].slice(0, 2);
      return h("span", { class: "embleme", "aria-hidden": true }, sigle.toLocaleUpperCase("en"));
    }
    function enIcone(b, p) {
      const n = boucle.aChoisir(p.id).length;
      b.classList.add("projet-icone");
      b.title = nomProjet(p);
      b.setAttribute("aria-label", court(p) + (n ? " · " + n + " to choose" : ""));
    }
    // Une hiérarchie de présentation, sans modifier les projets ni leur rattachement Kanban.
    const explication = "Total agent time over 7 days. Projects are ranked by hours worked over 30 days, with more weight on recent work.";
    const enSuivi = id => boucle.fiches(id).some(f => ["besoin", "cours", "verif", "attente", "resultat"].includes(f.phase));
    // Des faits seulement : ce qui est fini, ce qui tourne, ce qui attend VJ. Jamais un pourcentage estimé.
    function avancee({p, jobs}) {
      const limite = Date.now() / 1000 - 7 * 86400, finis = (arbre()?.projets?.find(x => x.id === p.id)?.resultats || [])
        .filter(r => r.etat === "fini" && r.date > limite);
      const bilan = boucle.bilan(p.id), geste = prochainGeste(p.id);
      const besoin = besoinDe(p.id) || geste?.question, dernier = bilan || finis[0];
      // « En cours » exige un agent prouvé vivant. Une idée acceptée sans agent dit où elle en est.
      const vit = jobs.some(c => !c.doute), suivie = ["cours", "verif", "attente"].map(e => boucle.fiches(p.id).find(f => f.phase === e)).find(Boolean);
      return {
        etat: besoin ? "Your turn" : vit ? (jobs.length > 1 ? jobs.length + " in progress" : "In progress") : jobs.length ? "To confirm" : suivie ? boucle.libelle(suivie) : dernier ? "Finished " + COMMUN.relatif(dernier.date) : "",
        ton: besoin ? "decider" : vit ? "travaille" : jobs.length ? "file" : suivie ? boucle.ton(suivie) : "fait",
        geste: besoin && !geste?.question ? null : geste,
        resultat: bilan?.fait || finis[0]?.titre || "",
        lien: bilan?.lien || "", enCours: jobs.length, choisir: boucle.aChoisir(p.id).length,
      };
    }
    function vedette(b, q, menu, a, app) {
      b.classList.add("projet-recent");
      b.dataset.ton = a.ton;
      b.title = nomProjet(q.p) + " · " + COMMUN.tempsAgent(q.p.secondes7j) + " · " + explication;
      const compte = [a.enCours && a.ton !== "travaille" && a.enCours + " in progress", a.choisir && a.choisir + " to choose"].filter(Boolean).join(" · ");
      b.replaceChildren(h("span", {class: "avance-tete"}, embleme(q.p), h("span", {class: "intitule"}, court(q.p))));
      const options = h("div", {class: "ui-gestes"}, menu);
      const tete = h("div", {class: "avance-entete"}, b, options);
      const g = a.geste;
      const action = g ? btn(h("span", {class: "avance-proposition"},
        h("span", {class: "avance-action-tete"}, txt(g.question ? "Reply" : "Prepare in Chat"), h("span", {"aria-hidden": "true"}, "→")),
        txt(g.texte, "avance-texte"), sous(g.titre)), () => ouvrirChat(g), "calme avance-action",
      {"data-geste": g.fil, title: g.texte}) : null;
      const classe = "calme avance-lien", nom = nomProjet(q.p);
      const voir = a.lien ? lienApplication(memeDestination(a.lien, app?.href) ? app : {href: a.lien}, "View", classe, "View result · " + nom)
        : lienApplication(app, "View", classe, app?.href ? "Open app · " + nom : "View phone");
      const info = h("span", {class: "avance-info"},
        a.etat ? h("span", {class: "avance-etat"}, point(a.ton), a.etat) : "", sous(compte));
      const pied = h("div", {class: "avance-pied"}, info, voir);
      const carte = h("div", {class: "avance ui-objet", "data-ton": a.ton}, tete, action, pied);
      const fin = t => /[.!?:…]$/.test(t) ? t : t + ".";
      return window.ECOUTER(carte, "projet-" + q.p.id, () => [a.etat, g?.texte].filter(Boolean).map(fin).join(" ") || nomProjet(q.p), nomProjet(q.p));
    }
    function groupes(catalogue, mot) {
      // Le serveur rend les projets du plus travaillé au moins travaillé : chaque famille garde cet ordre.
      const reste = new Map(catalogue), resultat = [];
      const trouve = ({p, jobs, sites, enfants, projet}, faute) => COMMUN.note(mot, [...titresDe(p), ...(p.ouvrir && projet ? titresDe(projet.p) : []), ...(enfants || []).flatMap(titresDe), ...(sites || []).filter(s => !masque(s)).flatMap(titresDe), ...jobs.flatMap(c => [c.titre, ...(c.sous_agents || []).map(s => s.titre)])],
        [titreDe(rubrique(p)), dossierDe(p) ? nomDossier(dossierDe(p)) : ""], faute) >= 0;
      const faute = !![...reste.values()].length && ![...reste.values()].some(q => trouve(q)); // rien d’exact : une faute de frappe est admise
      const correspond = q => trouve(q, faute);
      if (!mot) {
        const pins = [...reste.values()].filter(q => q.p.site && favori(q.p) && !masque(q.p));
        for (const q of pins) { reste.delete(q.p.id); q.favori = true; }
        if (pins.length) resultat.push({nom: "Pinned", favoris: true, blocs: pins});
        const projets = [...reste.values()].filter(q => !q.p.site && !q.hors);
        const epingles = projets.filter(toujoursEnHaut);
        const disponibles = projets.filter(q => !place(q.p.id) && !masque(q.p) && !tri["place:" + q.p.id]);
        const avecGeste = disponibles.map(q => ({q, geste: avancee(q).geste})).filter(x => x.geste)
          .sort((a, b) => b.geste.question - a.geste.question).map(x => x.q);
        const premiers = [...epingles, ...avecGeste, ...disponibles.filter(q => !avecGeste.includes(q) && !dossierDe(q.p) && principaux.has(q.p.id) && (q.p.secondes7j > 0 || enSuivi(q.p.id)))
          .sort((a, b) => enSuivi(b.p.id) - enSuivi(a.p.id)).slice(0, Math.max(0, 6 - epingles.length - avecGeste.length))];
        if (premiers.length) {
          for (const q of premiers) { q.recent = true; reste.delete(q.p.id); }
          resultat.push({nom: "Projects to follow", recents: true, blocs: premiers});
        }
      }
      const groupes = new Map(nomsTri().map(n => [n, []]));
      for (const q of reste.values()) {
        const id = rubrique(q.p);
        if (mot && !correspond(q) && COMMUN.note(mot, [titreDe(id)]) < 0) continue;
        if (!groupes.has(id)) groupes.set(id, []);
        groupes.get(id).push(q);
      }
      for (const [id, blocs] of groupes) {
        if (!blocs.length) continue;
        resultat.push({id, nom: titreDe(id), blocs});
      }
      return resultat;
    }
    // Dit ce que fait le CEO sans jamais présenter une intention comme une activité.
    function bandeauCEO(c) {
      const marche = c.etat === "marche",
        vit = marche && c.confirme,
        t = marche && c.travail,
        dit = {
          marche: vit ? "The CEO is working" : "CEO cycle started, activity unconfirmed",
          file: "The CEO is waiting",
          suite: "CEO is idle. Next cycle pending.",
          attente: "CEO is idle. Next cycle scheduled.",
          pause: "CEO paused",
          bloque: "CEO blocked",
        }[c.etat] || "CEO status unavailable",
        heure = marche ? temps(c.depuis) : c.etat === "attente" ? temps(c.jusqua, quand) : null,
        contenu = [
          h("strong", {}, txt("", "pastille"), h("span", {}, dit, heure && (marche ? " depuis " : " "), heure, c.pause && marche ? ", pausing after this cycle" : "")),
          t ? h("span", { class: "carte-ceo-tache" }, t.code ? t.code + " · " + t.titre : "Outside the tree") : null,
          t || marche || c.raison ? h("span", {}, ...(t ? [t.phrase, " (reported at ", temps(t.date), ")"] : [marche ? "Task not yet announced" : c.raison])) : null,
        ],
        attrs = { "data-etat": c.etat, ...(vit ? { "data-vit": "" } : {}) };
      const e = t && points[t.id]
        ? btn("", () => {
            cible = t.id;
            branche = points[t.id].pole;
            deplies.add(t.id);
            afficher();
          }, "carte-ceo", attrs)
        : h("div", { class: "carte-ceo", ...attrs });
      e.append(...contenu.filter(Boolean));
      return e;
    }
    function afficher() {
      fermerDossier();
      annulerPlan();
      cadre.querySelectorAll(".etat-carte, .carte-ceo, .carte-bas").forEach((e) => e.remove());
      cadre.classList.add("mentale");
      signature = null;
      if (menu.matches(":popover-open")) menu.hidePopover();
      menu.replaceChildren();
      if (portefeuille) {
        barre.replaceChildren();
        atelier();
        return;
      }
      const commandes = [
        ico("Projects", "avant", projets),
        ico("Recenter", "cadrer", () => ensemble()),
        ico("Search", "chercher", chercher),
        btn(
          "History",
          () => {
            passe = !passe;
            if (!passe && points[cible] && fait(points[cible])) cible = "";
            afficher();
            (compact.matches ? plusActions : barre.querySelector('[aria-label="History"]'))?.focus({preventScroll: true});
          },
          "calme",
          { "aria-label": "History", "aria-pressed": String(passe) },
        ),
        btn(tout ? "Close all" : "Open all", () => ensemble("", !tout), "", {
          "aria-expanded": String(tout),
        }),
      ];
      for (const [b, code] of [[commandes[3], "passe"], [commandes[4], tout ? "reduire" : "ouvrir"]]) {
        const nom = b.textContent;
        b.title = nom;
        b.setAttribute("aria-label", nom);
        b.classList.add("ico-nom");
        b.replaceChildren(dessin(code), h("span", {}, nom));
      }
      if (compact.matches) {
        for (const b of commandes.slice(0, 3)) b.append(txt(b.getAttribute("aria-label")));
        menu.replaceChildren(...commandes.slice(0, 4));
        barre.replaceChildren(commandes[4], plusActions, menu);
      } else barre.replaceChildren(...commandes);
      corps.before(
        h(
          "div",
          { class: "etat-carte" },
          ...["Now", "Scheduled", "Planned", ...(passe ? ["Done"] : [])].map((t) =>
            h("span", { "data-etat": t }, txt("", "pastille"), t),
          ),
          d.incomplet ? sous("Incomplete sources") : null,
        ),
      );
      if (d.ceo) cadre.prepend(bandeauCEO(d.ceo));
      dessiner();
    }
    const section = (titre, texte) => (texte ? [h("h3", {}, titre), h("p", {}, texte)] : []);
    const plus = (nom, ...contenu) => h("details", {}, h("summary", {}, nom), ...contenu);
    const ecrans = (id) =>
      d.ecrans[id] ? lien("View screens", `/prive/systemes#god-pause/decision/${d.ecrans[id]}/${id}`) : null;
    const saut = (id) => btn(lib(points[id]), () => ouvrirPoint(id));
    // Les contrôles n’avancent jamais le Kanban eux-mêmes. La prévision est liée au relevé et à la session.
    let edition = false,
      ecriture = false,
      tour = 0;
    const noms = {
      choisir: "Apply this choice",
      repondre: "Save my reply",
      orienter: "Change direction",
      retablir: "Restore this direction",
      lancer: "Start",
      reprendre: "Resume",
      pause: "Pause",
      preciser: "Save the clarification",
      ajouter: "Add item",
      creuser: "Prepare research",
      t3: "Start an agent",
    };
    async function poster(cmd) {
      const r = await fetch(RELAIS + "/cap", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "piloter_carte_projet", ...cmd }),
      });
      const rep = await r.json();
      if (!r.ok) throw Error(rep.erreur || "The card is out of date.");
      return rep;
    }
    function formulaire(id, geste, extras = {}, titre = points[id].titre) {
      const cmd = { point: id, geste, revision: d.revision, projet: d.projet, ...extras };
      const champs = [],
        retour = btn("Back to the item", () => ouvrirPoint(id));
      const alerte = h("p", { role: "status" });
      function saisir(cle, nom) {
        const champ = h("input", {
          type: "text",
          maxlength: 180,
          autocomplete: "off",
          required: "",
          name: cle,
        });
        champs.push(h("label", {}, nom, champ));
      }
      if (["choisir", "retablir"].includes(geste)) saisir("motif", "Why this choice?");
      if (geste === "orienter") saisir("texte", "What needs to change?");
      if (geste === "ajouter") {
        saisir("texte", "Specific action");
        saisir("preuve", "Expected evidence");
      }
      if (geste === "preciser") saisir("texte", "Clarification for the agent");
      if (geste === "repondre") saisir("texte", filT3(points[id]) ? "What you verified" : points[id].gere ? "Evidence verified by VJ" : "Your reply");
      const voir = btn(
        "Review the impact",
        async () => {
          for (const champ of fiche.querySelectorAll("input")) {
            if (!champ.reportValidity()) return;
            cmd[champ.name] = champ.value;
          }
          if (geste === "orienter") {
            cmd.motif = cmd.texte;
            cmd.code = points[id].code;
          }
          voir.disabled = true;
          alerte.textContent = "Checking dependencies…";
          const n = tour;
          try {
            const rep = await poster(cmd);
            if (n === tour && voir.isConnected) prevision(cmd, rep, titre);
          } catch (e) {
            alerte.textContent = e.message;
            voir.disabled = false;
          }
        },
        "fort",
      );
      panneau(
        titre,
        noms[geste],
        geste === "orienter"
          ? h(
              "p",
              {},
              "Existing follow-up work will be put on hold to explore this direction. You can start the research separately.",
            )
          : null,
        geste === "lancer"
          ? h(
              "p",
              {},
              "Hermes handles available items in parallel, then their follow-ups. Research only, with no spending or publishing.",
            )
          : null,
        geste === "pause"
          ? h(
              "p",
              {},
              "The current attempt will stop. Resuming reuses the same card. Unsaved work will be lost.",
            )
          : null,
        ...champs,
        voir,
        retour,
        alerte,
      );
      edition = true;
      if (!champs.length) voir.click();
    }
    // Mêmes conditions que cap_t3.permettre, qui tranche.
    function agentT3(p, classe = "fort") {
      const fil = filT3(p);
      const libre = libreT3(p) && actif(p) && !fait(p) && !["Palier", "Destination"].includes(p.genre) && (!p.option || p.retenu) &&
        !["actif", "incertain", "file", "faire", "revue"].includes(p.kanban?.etat);
      const lancerT3 = libre ? btn(noms.t3, () => formulaire(p.id, "t3"), classe) : null;
      if (fil) return [
        txt({ lancement: "Starting agent…", actif: "An agent is working", termine: "The agent replied", arrete: "Agent stopped" }[fil[1]] || "Agent unavailable"),
        fil[0] ? h("a", { href: fil[0], class: "ui-btn", target: "_blank", rel: "noopener" }, "Open in Chat") : null,
        fil[1] === "termine" && !fait(p) && p.etat !== "bloque" && !d.decisions[p.id] ? btn("Approve result", () => formulaire(p.id, "repondre"), classe) : null,
        lancerT3,
      ].filter(Boolean);
      return lancerT3 ? [lancerT3] : [];
    }
    function prevision(cmd, rep, titre) {
      const id = cmd.point,
        action = cmd.geste;
      function montrer(i) {
        return points[i] ? vers(points[i]) : h("p", {}, rep.codes[i] + " · " + rep.nouveaux[i]);
      }
      function effets(titre, liste) {
        const codes = liste.map((i) => points[i]?.code || rep.codes[i]).filter(Boolean);
        return h(
          "p",
          {},
          titre +
            " : " +
            (codes.slice(0, 6).join(", ") || "aucun") +
            (codes.length > 6 ? " and " + (codes.length - 6) + " others" : ""),
        );
      }
      function lot(nom, liste) {
        if (!liste.length) return null;
        const bloc = plus(nom + " · " + liste.length);
        bloc.addEventListener("toggle", () => {
          if (bloc.open && bloc.childElementCount === 1) bloc.append(...liste.map(montrer));
        });
        return bloc;
      }
      const suite = rep.ordres.length
        ? `${rep.ordres.length - rep.attente} ready, ${rep.attente} after their prerequisites. No purchases.`
        : action === "reprendre"
          ? "The same card will retry once its prerequisites are met."
          : action === "pause"
            ? "This card needs your approval to restart."
            : "Nothing will start. Earlier evidence and branches remain available.";
      const resultat = h("p", { role: "status" });
      const appliquer = btn(
        action === "lancer" ? "Start · " + rep.ordres.length : noms[action],
        async () => {
          if (ecriture) return;
          appliquer.disabled = ecriture = true;
          resultat.textContent = "Saving…";
          try {
            const rep2 = await poster({ ...cmd, confirmation: rep.confirmation });
            const encore = appliquer.isConnected;
            if (encore) quitterFiche();
            await relire(true);
            if (encore && !erreur && !signal.aborted && fiche.hidden) {
              ouvrirPoint(points[rep2.point] ? rep2.point : "but");
              const confirmation = h(
                "p",
                { role: "status" },
                rep2.verifier
                  ? "Pause saved. Agent stop still needs verification."
                  : action === "t3"
                    ? "Agent started in Chat."
                  : action === "lancer"
                    ? "Sent to Kanban. Activity still needs verification."
                    : "Saved to the card.",
              );
              fiche.querySelector("h2").after(confirmation);
            }
          } catch (e) {
            resultat.textContent = e.message + " Return to the item to check its status.";
            await relire();
          } finally {
            ecriture = false;
          }
        },
        "fort",
      );
      if (action === "t3") {
        panneau(titre, "Before confirming",
          h("p", {}, "An agent will open a live Chat conversation with " + rep.modele + " and work on this task. The agent will ask before spending, publishing, or sending a message."),
          appliquer, btn("Cancel", () => ouvrirPoint(id)), resultat);
        edition = true;
        return;
      }
      panneau(
        titre,
        "Before confirming",
        h("p", {}, suite),
        effets(
          "Change",
          rep.touche.filter((i) => !rep.ajoutes.includes(i)),
        ),
        effets("Addition", rep.ajoutes),
        effets("On hold", rep.tombe),
        lot("Additions", rep.ajoutes),
        ...[
          ...new Set(
            [...rep.ajoutes, ...rep.tombe, ...rep.touche]
              .map((i) => points[i]?.pole)
              .filter((k) => k && k !== points[id].pole),
          ),
        ].map((k) =>
          sous(
            aspect(k) +
              " · " +
              [...rep.tombe, ...rep.touche]
                .filter((i) => points[i]?.pole === k)
                .slice(0, 3)
                .map((i) => points[i].code)
                .join(", "),
          ),
        ),
        rep.commune
          ? h("p", {}, "Proposed shared rule. Confirming applies it to this project only.")
          : null,
        rep.externes.length
          ? h("p", {}, "An independent card must first be paused by its owner.")
          : null,
        rep.pauses.length
          ? h(
              "p",
              {},
              `Pause: ${rep.pauses
                .slice(0, 2)
                .map((i) => points[i].titre)
                .join(", ")}${rep.pauses.length > 2 ? "…" : ""}. Unsaved work may be lost.`,
            )
          : null,
        lot("To pause", rep.pauses),
        lot("Outside this canvas", rep.externes),
        lot("Affected work", rep.travaux),
        lot("Actions to start", rep.ordres),
        lot("On hold", rep.tombe),
        lot("To review", rep.touche),
        action !== "lancer" ? lot("Kept", rep.reste) : null,
        rep.prochain && rep.prochain !== rep.ancien
          ? h("p", {}, "New blocker: " + (points[rep.prochain]?.titre || rep.nouveaux[rep.prochain]))
          : null,
        rep.externes.length ? null : appliquer,
        btn("Cancel", () => ouvrirPoint(id)),
        resultat,
      );
      edition = true;
    }
    function historique(id, liste = d.historique, suite = d.precedents) {
      panneau(
        "Restore a direction",
        d.nom,
        ...liste.flatMap((a) => [
          h("h3", {}, points[a.point]?.code + " · " + a.titre),
          h("p", {}, temps(a.date), a.titre !== a.motif ? " · " + a.motif : ""),
          ...(a.bilan
            ? couples(a.bilan).map(([k, codes]) => h("p", {}, k + " : " + (codes.join(", ") || "aucun")))
            : []),
          ...(a.avant != null
            ? [
                btn("Restore previous step", () =>
                  formulaire(id, "retablir", { ancien: String(a.avant) }, a.titre),
                ),
              ]
            : []),
          btn("Compare before restoring", () =>
            formulaire(id, "retablir", { ancien: String(a.id) }, a.titre),
          ),
        ]),
        suite
          ? btn("Older", async (e) => {
              try {
                const rep = await poster({
                  point: id,
                  projet: d.projet,
                  revision: d.revision,
                  geste: "historique",
                  avant: String(liste.at(-1).id),
                });
                if (e.target.isConnected) historique(id, rep.historique, rep.historique.length === 8);
              } catch (err) {
                e.target.after(h("p", {}, err.message));
              }
            })
          : null,
        btn("Initial direction", () => formulaire(id, "retablir", { ancien: "0" }, "Initial direction")),
        btn("Back to the item", () => ouvrirPoint(id)),
      );
      edition = true;
    }
    function lancer(id, niveau, nom) {
      return btn(nom, () => formulaire(id, "lancer", { niveau }, niveau === "point" ? points[id].titre : nom));
    }
    function consulter(p) {
      const texte = h("p", { role: "status" });
      const lire = btn("Read the report", async () => {
        lire.disabled = true;
        try {
          const rep = await poster({ projet: d.projet, revision: d.revision, geste: "bilan", point: p.id });
          texte.textContent = rep.bilan;
          lire.hidden = true;
        } catch (e) {
          texte.textContent = e.message;
          lire.disabled = false;
        }
      });
      return h("div", {}, lire, texte);
    }
    function piloter(p) {
      const id = p.id,
        k = p.kanban;
      const possible = !p.retrait && p.etat !== "ecarte" && (!p.option || p.retenu);
      const action = (nom, geste) => btn(nom, () => formulaire(id, geste));
      return [
        possible && p.groupe ? lancer(id, "groupe", "Start group") : null,
        possible && p.retenu && p.option === id ? lancer(id, "branche", "Start this branch") : null,
        p.gere && !k.protege && ["termine", "bloque", "vj"].includes(k.etat) ? consulter(p) : null,
        possible && !p.orientation && p.gere && !k.protege && p.etat === "pause" && libreT3(p)
          ? action("Resume", "reprendre")
          : null,
        possible && p.gere && !k.protege && ["actif", "incertain", "file", "faire"].includes(p.etat)
          ? action("Pause", "pause")
          : null,
        possible && p.gere && !k.protege && p.etat === "termine" && k.constat
          ? action("Approve evidence", "repondre")
          : null,
        possible && !k && libreT3(p) && p.etat === "pret" ? lancer(id, "point", "Start with Hermes") : null,
        possible && !k && p.qui === "VJ" && p.etat === "vj" && !d.decisions[id]
          ? action("Reply", "repondre")
          : null,
        possible && p.genre === "Palier" ? lancer(id, "palier", "Start milestone") : null,
        possible && (!k || (p.gere && !k.protege)) && !["acte", "valide", "termine", "inconnu"].includes(p.etat)
          ? action("Clarify", "preciser")
          : null,
        possible ? action("Add an item", "ajouter") : null,
        possible ? action("Explore this branch", "creuser") : null,
      ];
    }
    const lire = (partie, id = projet) => partie === "accueil" ? accueil(RELAIS) : lireCarte(RELAIS, partie, id, signal);
    async function lireProjet(id) {
      const [a, b, c] = await Promise.all([lire(undefined, id), lire("socle", id), lire("reperes", id)]);
      if (!a.revision || a.revision !== b.revision || a.revision !== c.revision ||
        cles(b.points).some((i) => Object.hasOwn(a.points, i))) throw Error("Revision");
      a.liens.push(...b.liens);
      return [a, { ...a.points, ...b.points }, c];
    }
    function direction(p) {
      if (!actif(p) || p.direction || (p.option && !p.retenu)) return null;
      return btn("Change direction", () => formulaire(p.id, "orienter", {}, lib(p)));
    }
    function ouvrirPoint(id) {
      if (!Object.hasOwn(points, id)) return;
      const p = points[id],
        dec = d.decisions[id],
        choix = p.option && cles(d.decisions).find((i) => d.decisions[i].options[p.option]),
        lie = d.liens
          .filter((l) => l.a === id && l.type === "bloque")
          .map((l) => points[l.de])
          .filter(Boolean);
      selection = id;
      edition = false;
      const options = [];
      if (dec) {
        options.push(...section("Recommendation: " + dec.options[dec.recommande].nom, dec.motif));
        for (const [k, o] of couples(dec.options)) {
          const choix = k === dec.choisi;
          options.push(
            h("h3", {}, points[k].code + " · " + o.nom + (choix ? " · Selected" : "")),
            h("p", {}, o.ouvre + " " + o.ferme + " " + o.refutation),
            ...o.effets
              .filter((i) => points[i])
              .map((i) => btn(aspect(points[i].pole) + " · " + lib(points[i]), () => ouvrirPoint(i))),
            !choix && actif(p) && ["vj", "acte"].includes(p.etat)
              ? btn("Choose: " + o.nom, () => formulaire(id, "choisir", { option: k }, o.nom))
              : null,
          );
        }
      }
      const controle = piloter(p).filter(Boolean);
      const repondre = controle.find((b) => b.textContent === "Reply");
      if (repondre) repondre.classList.add("fort");
      const principal = actif(p) && p.qui === "VJ" && p.etat === "vj" && !dec && !p.kanban;
      const outils = projet ? [] : controle.filter((b) => b !== repondre);
      if (actif(p) && !projet)
        outils.push(
          lancer(id, "phase", "Start phase"),
          lancer(id, "cap", "Start available project items"),
        );
      if (d.historique.length) outils.unshift(btn("History", () => historique(id)));
      const dir = direction(p);
      const agent = agentT3(p, principal ? "" : "fort");
      if (dir && !principal && !dec && !agent.length) dir.classList.add("fort");
      const actions = [
        principal ? repondre : null,
        ...agent,
        dir,
        choix ? btn("View choice", () => ouvrirPoint(choix)) : null,
      ].filter(Boolean);
      panneau(
        lib(p),
        aspect(p.pole) + " / " + d.phases[p.phase].nom,
        h("p", { class: "fiche-etat" }, h("strong", { "data-etat": val(p) }, bilan(p)), sous(({ Indispensable: "Essential", "Plus tard": "Later" })[p.importance] || p.importance)),
        actions.length ? h("div", { class: "fiche-actions" }, ...actions) : null,
        ecrans(id),
        ...section("Direction", p.orientation),
        ...section("Reply", p.reponse),
        ...section("Clarification", p.precision),
        p.voie ? saut(p.voie) : null,
        ...options,
        ...section("Why", p.raison),
        ...section("Expected evidence", p.preuve),
        ...section("Finding", p.kanban?.constat),
        ...section("To do", p.gestes?.filter((geste) => geste !== p.titre).join(" · ")),
        lie.length ? h("h3", {}, "Prerequisites") : null,
        ...lie.map(vers),
        ...d.historique
          .filter((a) => a.point === id)
          .map((a) => h("p", {}, temps(a.date), " · ", a.titre, " · ", a.motif)),
        outils.length ? plus("Project management and history", ...outils) : null,
        btn("View branch " + aspect(p.pole), () => ensemble(p.pole)),
      );
      fiche.classList.add("fiche-point");
    }
    async function relire(force = false) {
      if (
        (!force && (lecture || ecriture || edition || recherche || !fiche.hidden || saisie())) ||
        signal.aborted
      )
        return;
      const ticket = ++sequence;
      lecture = true;
      try {
        if (portefeuille) {
          const lu = await lire("accueil");
          if (signal.aborted || ticket !== sequence || !portefeuille || !fiche.hidden) return;
          const afficherTout = erreur || !index || !corps.firstElementChild;
          index = lu;
          erreur = false;
          echecs = 0;
          boucle.dessiner();
          await lireIci();
          if (signal.aborted || ticket !== sequence || !portefeuille) return;
          if (afficherTout) afficher();
          else atelier();
          const cibleFiche = prendre("fiche");
          if (cibleFiche && !window.QG_TOILE.ficheProjet(cibleFiche)) panneau("Project not found", "Projects");
          return;
        }
        const [[a, recus, c], u] = await Promise.all([lireProjet(projet), portefeuille || !index ? lire("accueil") : index]);
        if (
          ticket !== sequence ||
          signal.aborted ||
          (!force && (edition || recherche || !fiche.hidden || saisie()))
        )
          return;
        // La révision ignore l’état des agents : sans cette comparaison, une carte ouverte ne verrait ni départ ni arrêt.
        const debut = !d,
          change = erreur || debut || a.revision !== d.revision || cles(recus).some((i) => recus[i].etat !== points[i]?.etat) || portefeuille || JSON.stringify(a.ceo) !== JSON.stringify(d.ceo) || JSON.stringify(c.fils) !== JSON.stringify(rep.fils);
        d = a;
        points = recus;
        rep = c;
        index = u;
        erreur = false;
        echecs = 0;
        if (change || force) {
          const pos = corps.scrollTop;
          const focus = document.activeElement?.dataset;
          afficher();
          if (portefeuille && focus) {
            for (const k of ["projet", "creer"]) if (focus[k])
              corps.querySelector(`[data-${k}="${CSS.escape(focus[k])}"]`)?.focus({ preventScroll: true });
          }
          corps.scrollTop = pos;
        }
        if (debut) {
          const ref = params.get("ref");
          const i = Object.hasOwn(points, ref)
            ? ref
            : valeurs(points).find((p) => p.code === ref?.toUpperCase())?.id;
          if (i) ouvrirPoint(i);
        }
      } catch (e) {
        if (signal.aborted || ticket !== sequence) return;
        // Au retour sur la page, la première lecture échoue souvent : garder l’écran et relire.
        if (++echecs < 4) setTimeout(relire, 1500 * echecs);
        if (e.message !== "401" && ((portefeuille ? index : d) && !erreur || echecs < 2)) return;
        erreur = true;
        cadre.querySelectorAll(".carte-ceo").forEach((e) => e.remove());
        barre.replaceChildren(
          h("strong", {}, "Loading interrupted"),
          btn("Retry", () => relire(true)),
        );
        corps.replaceChildren(h("p", { role: "alert" }, "Could not verify the project's status."));
      } finally {
        if (ticket === sequence) lecture = false;
      }
    }
    let reformat, largeurToile = corps.clientWidth;
    window.addEventListener(
      "resize",
      () => {
        clearTimeout(reformat);
        const largeurChange = largeurToile !== corps.clientWidth;
        reformat = setTimeout(() => {
          largeurToile = corps.clientWidth;
          if (!signal.aborted && portefeuille && index && !erreur) {
            signature = null;
            if (largeurChange && !champIci() && !dialogue.matches(".mp-tiroir[open]")) position = null;
            actualiserAtlas();
          } else if (!signal.aborted && d && !recherche && fiche.hidden && !portefeuille) afficher();
        }, largeurChange ? 0 : 150);
      },
      { signal },
    );
    corps.append(window.QG_SQUELETTE?.("carte") ?? "Loading projects…");
    if (portefeuille && dernier) try {
      index = dernier;
      afficher();
    } catch { index = undefined; } // copie d’une ancienne version : la lecture la remplace
    const horloge = setInterval(relire, 30000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) relire(); }, { signal });
    // La recherche mène à la carte elle-même, dépliée à sa place.
    function surToile() {
      replier();
      if (!portefeuille || !fiche.hidden || filtre) projets();
    }
    function montrer(attribut, id) {
      const carte = () => corps.querySelector(`[data-${attribut}="${CSS.escape(id)}"]`);
      position = signature = null;
      atelier();
      if (!carte()) return;
      const r = (carte().closest(".avance, .rameau-ouvert") || carte()).getBoundingClientRect(), c = corps.getBoundingClientRect();
      position = [r.right > c.right || r.left < c.left ? c.left + 16 - r.left : 0, Math.min(0, c.top + sousTete() + 14 - r.top), 1];
      signature = null;
      atelier();
      carte().focus({ preventScroll: true });
    }
    toile.affichageProjet = affichageProjet;
    toile.placerProjet = placerProjet;
    window.QG_TOILE.filtrer = valeur => {
      if (!portefeuille || !fiche.hidden || filtre === valeur) return;
      filtre = valeur;
      position = null;
      corps.scrollTop = 0;
      actualiserAtlas();
    };
    window.QG_TOILE.ficheProjet = id => {
      const p = index?.projets.find(q => q.id === id || q.alias?.includes(id));
      if (!p || erreur) return false;
      if (triActif) toile.modifier();
      surToile();
      if (document.activeElement?.matches("input")) document.activeElement.blur(); // sinon fermer la fiche rouvre la recherche et le clavier
      superposer(p);
      return true;
    };
    window.QG_TOILE.tache = id => {
      const projet = !erreur && index && (arbre() || null)?.projets.find(p => p.actifs?.some(c => c.id === id));
      if (!projet && !erreur && arbre() && /^t_[0-9a-f]{8}$/.test(id)) return ouvrirCarte(id), true; // en attente ou finie : sa fiche
      if (!projet) return false;
      if (triActif) toile.modifier();
      surToile();
      tacheIci = id;
      const groupe = [...catalogueProjets(arbre(), true).values()].find(q => q.jobs.some(c => c.id === id));
      agentsIci = groupe?.p.id || projet.id;
      montrer("travail", id);
      return true;
    };
    // Même lecture que la fiche projet. La fenêtre ne modifie jamais le Kanban.
    toile.etapesReels = () => (index?.projets || []).map(p => ({
      id: p.id, nom: nomProjet(p),
      etapes: [
        ...boucle.aChoisir(p.id).map(f => ({ id: "choix-" + f.id, titre: f.quoi, statut: "question" })),
        ...(p.cartes || []),
      ].filter(c => c.titre),
    }));
    window.QG_TOILE.nom = id => { const p = index?.projets.find(q => q.id === id); return p && nomProjet(p); };
    window.QG_TOILE.ouvrir = () => {
      replier();
      if (!portefeuille || !fiche.hidden || filtre) projets();
      else naviguer?.();
      window.QG_FENETRES?.accueil();
    };
    parent.addEventListener("abort", () => {
      delete toile.modifier;
      delete toile.etapesReels;

      window.QG_FENETRES?.demonter();
      delete toile.actualiser;
      delete toile.affichageProjet;
      delete toile.placerProjet;
      delete window.QG_TOILE.ouvrir;
      delete window.QG_TOILE.nom;
      delete window.QG_TOILE.filtrer;
      delete window.QG_TOILE.ficheProjet;
      delete window.QG_TOILE.tache;
      recherche?.close();
      annulerPlan();
      clearInterval(horloge);
      clearTimeout(reformat);
      clearTimeout(prochainSuivi);
      fin.abort();
      barre.remove();
      for (const menu of cadre.querySelectorAll("dialog.mp-contextuel[open]")) menu.close();
      cadre.remove();
    }, { once: true });
    compact.addEventListener("change", () => { if (d && points) afficher(); }, { signal });
    relire();
  }
})();
