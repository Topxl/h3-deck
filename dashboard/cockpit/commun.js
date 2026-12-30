/* Outils communs des vues : créer un élément, écrire un nombre, un prix, un âge.
   Un format se change ici, jamais dans une vue. */
window.COMMUN = (function () {
  "use strict";
  const ecrire = (x, min, max) => x.toLocaleString("en-GB", { minimumFractionDigits: min, maximumFractionDigits: max });
  const absent = (n) => n == null || isNaN(n);

  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  // couleur stable tirée d'un nom ; l'éclat se règle dans jetons.css
  function teinte(nom) {
    let h = 0;
    for (const c of String(nom)) h = (h * 31 + c.charCodeAt(0)) % 360;
    return "hsl(" + h + " var(--teinte-force) var(--teinte-clarte))";
  }
  // valeur d'un jeton en nombre (px, ou ms pour une durée), pour ce que le CSS n'atteint pas : canevas et animations
  function jeton(nom) {
    const v = getComputedStyle(document.body).getPropertyValue("--" + nom).trim();
    return parseFloat(v) * (/\ds$/.test(v) ? 1000 : 1);
  }
  // 950, 1,2 k, 34 k, 5,6 M, 1,2 Md
  function compact(n, vide = "?") {
    if (absent(n)) return vide;
    const a = Math.abs(n), [d, u] = a >= 1e9 ? [1e9, "B"] : a >= 1e6 ? [1e6, "M"] : a >= 1e3 ? [1e3, "K"] : [1, ""];
    return ecrire(n / d, 0, d > 1 && a / d < 10 ? 1 : 0) + u;
  }
  // <0,01 $, 12,30 $, 1 234 $
  function dollars(n, vide = "?") {
    if (absent(n)) return vide;
    if (n === 0) return "$0";
    if (n > 0 && n < 0.01) return "<$0.01";
    return "$" + (Math.abs(n) >= 1000 ? ecrire(n, 0, 0) : ecrire(n, 2, 2));
  }
  // `ts` en secondes : « il y a 3 h », « dans 2 j »
  function relatif(ts, vide = "unknown date", maintenant = Date.now() / 1000) {
    if (!ts) return vide;
    const s = maintenant - ts, a = Math.abs(s);
    const t = a < 90 ? "1 min" : a < 3600 ? Math.round(a / 60) + " min" : a < 129600 ? Math.round(a / 3600) + " h"
      : a < 3888000 ? Math.round(a / 86400) + " d" : Math.round(a / 2592000) + " mo";
    return s < 0 ? "in " + t : t + " ago";
  }
  function tempsAgent(secondes) {
    const min = Math.floor(secondes / 60), heures = Math.floor(min / 60);
    if (!heures) return min ? min + " min" : "< 1 min";
    return heures + " h" + (min % 60 ? " " + String(min % 60).padStart(2, "0") : "");
  }
  /* Recherche du QG : sans accents, mots dans n'importe quel ordre, une faute de frappe tolérée si `faute`. */
  const mots = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  // Une lettre en trop, oubliée, remplacée ou inversée ; la première est juste et la fin peut manquer.
  function proche(a, b) {
    if (a.length < 4) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    if (!i) return false;
    const suite = (de, da) => b.slice(de).startsWith(a.slice(da));
    return i === a.length || suite(i + 1, i + 1) || suite(i, i + 1) || suite(i + 1, i) || (a[i] === b[i + 1] && a[i + 1] === b[i] && suite(i + 2, i + 2));
  }
  // 0 titre exact, 1 début du titre, 2 début d'un mot du titre, 3 ailleurs dans le titre, 4 ailleurs, 5 à une faute près, -1 non.
  function note(q, titres, autres = [], faute = false) {
    const m = mots(q), colle = m.join("");
    if (!colle) return 0;
    const t = titres.map(mots);
    if (t.some((w) => w.join("") === colle)) return 0;
    if (t.some((w) => w.join("").startsWith(colle))) return 1;
    if (t.some((w) => w.some((_, i) => w.slice(i).join("").startsWith(colle)))) return 2;
    const dans = (liste) => { const s = liste.flat().join(" "); return m.every((x) => s.includes(x)); };
    if (dans(t)) return 3;
    if (dans([...t, ...autres.map(mots)])) return 4;
    return faute && m.every((x) => t.flat().some((w) => w.includes(x) || proche(x, w))) ? 5 : -1;
  }
  // `champs(x)` rend [titres, autres textes]. Le meilleur d'abord, puis l'ordre reçu.
  function trier(liste, q, champs, faute = false) {
    if (!mots(q).length) return [];
    return liste.map((x) => ({ x, note: note(q, ...champs(x), faute) })).filter((r) => r.note >= 0).sort((a, b) => a.note - b.note);
  }
  /* Redessiner une zone sans perdre le clavier : l'élément de même data-k reprend le focus, sinon un secours, sinon le premier bouton. */
  function gardeFocus(zone, dessiner, ...secours) {
    const a = document.activeElement, cle = zone.contains(a) ? a.dataset.k || "" : null;
    dessiner();
    if (cle === null || zone.contains(document.activeElement)) return;
    const ici = [...zone.querySelectorAll("[data-k]")], b = [cle, ...secours].map((k) => ici.find((e) => e.dataset.k === k)).find(Boolean) || zone.querySelector("button");
    if (b) b.focus({ preventScroll: true });
  }

  // Pourquoi le micro n'est pas venu, et le geste qui le rend. Android ne pose pas la question sous une bulle flottante (VJ 29/12).
  async function microAbsent(e) {
    if (e?.name === "NotFoundError") return "No microphone found.";
    if (e?.name !== "NotAllowedError") return "The microphone is not responding. Another app may be using it.";
    if (/; wv\)/.test(navigator.userAgent)) return "Microphone blocked. Touch and hold the H3 Deck icon, then open App info, Permissions, and Microphone.";
    const etat = await navigator.permissions?.query({ name: "microphone" }).then((p) => p.state, () => "");
    if (etat === "prompt" && /Android/.test(navigator.userAgent)) return "A floating overlay is blocking Chrome from requesting microphone access. Hide it and try again.";
    return "H3 Deck cannot use the microphone. In Chrome, open Settings, Site settings, and Microphone, then allow H3 Deck.";
  }
  // Un pas d'historique commun au navigateur et à la WebView Android.
  // Chaque fenêtre garde sa propre fermeture (dictée, sauvegarde, focus).
  const couches = new Map();
  let pas = false, nettoyage = false, adresse;
  function sommet() {
    for (const [cle, c] of couches) if (!c.visible()) couches.delete(cle);
    return [...couches.values()].at(-1);
  }
  function synchroniser() {
    if (nettoyage) return;
    if (sommet()) {
      if (!pas) {
        history.pushState({ ...history.state, dialogue: 1 }, "");
        adresse = location.href;
        pas = true;
      }
    } else if (pas) {
      nettoyage = true;
      history.back();
    }
  }
  // Une appli du QG encadrée dans une fenêtre partage le pas d'historique de la page qui la porte.
  const hote = window.parent !== window && window.parent.COMMUN;
  function retirer(cle) {
    if (hote) return hote.retirer(cle);
    if (!couches.delete(cle)) return;
    // Une action peut fermer puis ouvrir un menu ou changer de page.
    queueMicrotask(synchroniser);
  }
  function couche(cle, visible, fermer, zone = () => cle) {
    if (hote) return hote.couche(cle, () => !!window.frameElement && visible(), fermer, zone);
    couches.set(cle, { visible, fermer, zone });
    synchroniser();
  }
  function modale(fen, fermer = () => fen.close()) {
    fen.showModal();
    couche(fen, () => fen.isConnected && fen.open, fermer);
    fen.addEventListener("close", () => { if (!fen.open) retirer(fen); }, { once: true });
  }
  // Un second appui sur une annexe retire aussi le menu qui porte son bouton.
  function revenir(n) {
    couches.clear();
    history.go(-n - (pas ? 1 : 0));
    pas = nettoyage = false;
  }
  function pousser(etat, url) {
    couches.clear();
    if (pas && !nettoyage) history.replaceState(etat, "", url);
    else history.pushState(etat, "", url);
    pas = nettoyage = false;
  }
  function remplacer(url) {
    history.replaceState(history.state, "", url);
    if (pas) adresse = location.href;
  }
  function oublier() {
    if (history.state?.dialogue) history.replaceState({ ...history.state, dialogue: 0 }, "");
  }
  oublier();
  window.addEventListener("popstate", (e) => {
    if (!pas) { oublier(); return; }
    e.stopImmediatePropagation();
    const active = !nettoyage && sommet();
    pas = nettoyage = false;
    // La conversation a pu recevoir son numéro pendant la saisie.
    if (adresse !== location.href) remplacer(adresse);
    try { if (active) active.fermer(); }
    finally { synchroniser(); }
  }, true);
  document.addEventListener("toggle", ({target: menu}) => {
    if (!menu.hasAttribute("popover")) return;
    const visible = () => menu.isConnected && menu.matches(":popover-open");
    if (visible()) couche(menu, visible, () => menu.hidePopover());
    else retirer(menu);
  }, true);
  // Lien direct : le premier Retour retrouve le parent, y compris dans la WebView.
  function parentDirect(url, etat) {
    if (history.state) return;
    const cible = location.href;
    history.replaceState({ racine: 1 }, "", url);
    history.pushState(etat, "", cible);
  }

  // Le bord gauche revient d'un niveau. Le titre d'une fenêtre se tire aussi
  // vers le bas. Garder les gestes du contenu (photo, carte, curseur, tri).
  let depart;
  function annuler() {
    depart?.cible.removeEventListener("touchend", terminer, true);
    depart?.cible.removeEventListener("touchcancel", annuler, true);
    depart = null;
  }
  const passif = { capture: true, passive: true };
  document.addEventListener("touchstart", e => {
    annuler();
    const cible = e.target;
    if (hote || e.touches.length !== 1 || nettoyage || cible.closest(
      "input,textarea,select,[contenteditable],audio,video,canvas,[role=slider],.rl-fenetre"
    )) return;
    const active = sommet(), zone = active?.zone();
    if (active && !zone?.contains(cible)) return;
    if (cible.closest(".carte-monde") && !cible.closest(".mp-dossier > header")) return;
    const {clientX:x, clientY:y, identifier:id} = e.touches[0];
    const bord = x <= Math.max(0, zone?.getBoundingClientRect().left || 0) + 44;
    if (!active && !bord) return;
    const titre = active && getComputedStyle(cible).getPropertyValue("--qg-retour").trim() === "1";
    if (!titre && !bord) return;
    for (let el = cible; el && el !== zone; el = el.parentElement) {
      const style = getComputedStyle(el);
      // Un composant qui réserve déjà le glissé horizontal reste seul à le traiter.
      if (!titre && /^(none|pan-y|pan-up|pan-down)/.test(style.touchAction)) return;
      if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(style.overflowX)) return;
    }
    // Le chargement peut remplacer le message sous le doigt. Sa fin de
    // geste arrive alors sur l'ancien élément, sans remonter au document.
    const page = zone || cible.closest(".ch-fil, .rb-ecran") || cible;
    depart = { active, cible, page, x, y, id, titre, bord, url: location.href, temps: e.timeStamp };
    cible.addEventListener("touchend", terminer, { capture: true, passive: false });
    cible.addEventListener("touchcancel", annuler, passif);
  }, passif);
  function terminer(e) {
    const d = depart;
    annuler();
    if (!d || e.touches.length || d.id !== e.changedTouches[0].identifier || e.timeStamp - d.temps > 600 ||
        !d.page.isConnected || d.url !== location.href || sommet() !== d.active || nettoyage) return;
    const dx = e.changedTouches[0].clientX - d.x, dy = e.changedTouches[0].clientY - d.y;
    if (!(d.titre && dy > 35 && dy > 1.5 * Math.abs(dx)) &&
        !(d.bord && dx > 64 && dx > 1.5 * Math.abs(dy))) return;
    if (!d.active && !history.state?.chat && !history.state?.annexe && !history.state?.interne) return;
    if (e.cancelable) e.preventDefault();
    if (d.active) d.active.fermer();
    else history.back();
  }

  // Échap garde la priorité du sélecteur natif et des menus imbriqués.
  window.addEventListener("keydown", e => {
    if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.target.closest?.("select,option") ||
        document.querySelector(":popover-open")) return;
    const active = sommet();
    if (!active && (!history.state?.annexe || e.target.closest?.("input,textarea,[contenteditable]"))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (active) active.fermer();
    else history.back();
  }, true);
  /* Déplace un plan de travail. Pendant le geste, la carte graphique glisse l'image déjà peinte ;
     au repos, tout est repeint net. Au-delà du double ou de la moitié, l'image est refaite en route. */
  const mobiles = new Map();
  let arret, repos = null, reposer;
  function deplacer(n, x, y, z) {
    const depart = mobiles.get(n) ?? z, juste = z <= 2 * depart && z >= depart / 2;
    n.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
    n.style.willChange = juste ? "transform" : "";
    if (juste) mobiles.set(n, depart);
    else mobiles.delete(n);
    repos ||= new Promise(r => { reposer = r; });
    clearTimeout(arret);
    arret = setTimeout(() => {
      for (const m of mobiles.keys()) m.style.willChange = "";
      mobiles.clear();
      repos = null;
      reposer();
    }, 200);
  }
  // Promesse tenue quand le geste en cours s'arrête, sinon rien : charger un e-mail attend là.
  const finGeste = () => repos;
  function pictogramme(nom) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "ui-icone");
    const trait = document.createElementNS(svg.namespaceURI, "path");
    trait.setAttribute("d", window.QG_ICONES[nom]);
    svg.append(trait);
    return svg;
  }
  function boutonFermer(fermer, nom = "Close") {
    const bouton = el("button", "ui-btn calme icone ui-cible-tactile");
    bouton.type = "button";
    bouton.title = nom;
    bouton.setAttribute("aria-label", nom);
    bouton.append(pictogramme("fermer"));
    bouton.addEventListener("click", fermer);
    return bouton;
  }
  return { boutonFermer, deplacer, finGeste, pictogramme, revenir, parentDirect, couche, retirer, modale, pousser, remplacer, microAbsent, el, teinte, jeton, gardeFocus, compact, dollars, relatif, tempsAgent, note, trier };
})();
