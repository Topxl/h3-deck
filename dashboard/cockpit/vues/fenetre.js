/* Fenêtre commune à toutes les applis du QG : mobile, redimensionnable, posée sur la toile et gardée d'une visite à l'autre.
   Les applis s'inscrivent par QG_FENETRES.definir. */
window.QG_FENETRES = (() => {
  "use strict";
  const dessins = window.QG_ICONES;
  function el(tag, classe, texte) {
    const n = document.createElement(tag);
    if (classe) n.className = classe;
    if (texte) n.textContent = texte;
    return n;
  }
  function icone(trait) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const chemin = document.createElementNS(svg.namespaceURI, "path");
    chemin.setAttribute("d", trait);
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "ui-icone");
    svg.append(chemin);
    return svg;
  }
  function nommer(n, texte) {
    n.title = texte;
    n.setAttribute("aria-label", texte);
    return n;
  }
  function bouton(texte, clic, trait) {
    const b = el("button", trait ? "ui-btn icone" : "ui-btn");
    b.type = "button";
    if (trait) { nommer(b, texte); b.append(icone(trait)); }
    else b.textContent = texte;
    b.onclick = clic;
    return b;
  }
  function rangement(prefixe) {
    return {
      lire(cle) { try { return JSON.parse(localStorage.getItem(prefixe + cle)) || {}; } catch { return {}; } },
      sauver(cle, valeur) {
        try { localStorage.setItem(prefixe + cle, JSON.stringify(valeur)); return true; } catch { return false; }
      },
    };
  }

  // Capture limitée à la poignée. Un appui simple reste un clic.
  function glisser(zone, debut) {
    zone.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0 || e.target.closest("button,input,select,a")?.parentNode === zone) return;
      const geste = debut(e);
      if (!geste) return;
      let bouge = false;
      zone.setPointerCapture(e.pointerId);
      zone.onpointermove = m => {
        if (m.pointerId !== e.pointerId) return;
        const dx = m.clientX - e.clientX, dy = m.clientY - e.clientY;
        if (!bouge && Math.hypot(dx, dy) < 5) return;
        bouge = true;
        geste.bouger(dx, dy, m);
      };
      zone.onlostpointercapture = m => {
        if (m.pointerId !== e.pointerId) return;
        zone.onpointermove = zone.onlostpointercapture = null;
        if (bouge) geste.fin?.(m);
      };
    };
  }

  /* `contenu(fenetre)` rend les gestes propres à l'appli : remplir (obligatoire), pause, vider, demonter, et
     echap, qui rend vrai si la touche a servi à revenir en arrière. */
  function creer(hote, parent, centre, {id, nom, icone: trait, rangement: {lire, sauver}, rang, actions = [], plein = false, dimensions, fermerApp, fermerDepuisAccueil = true, contenu}) {
    const cle = "fenetre." + hote, etat = lire(cle);
    const cadre = el("section", "rl-fenetre");
    cadre.classList.toggle("rl-plein", plein);
    cadre.setAttribute("role", "dialog");
    cadre.setAttribute("aria-label", nom);
    cadre.tabIndex = -1;
    const tete = el("div", "rl-tete"), titre = el("strong", "", nom);
    const corps = el("div", "rl-corps"), erreur = el("div", "rl-erreur");
    erreur.setAttribute("role", "alert");
    const taille = bouton("Resize window", null, dessins.taille);
    taille.classList.add("rl-taille");
    // Même repère que les objets de la toile. Le calque survit au renouvellement
    // des cartes et garde les saisies, la vidéo et les gestes du panneau indépendants.
    const racine = el("div", hote === "systemes" ? "rl-couche rb verre" : "rl-couche");
    racine.classList.toggle("rl-agrandie", plein);
    const monde = el("div", "rl-repere");
    racine.append(monde);
    parent.append(racine);
    let origine, rect, saisi, camera, rejoindre = false;   // saisi : rect au début de l'appui, remplacé si on déplace
    const enregistrer = () => sauver(cle, etat);
    const pause = () => gestes.pause?.();
    const enGrand = () => !!etat.grand && !etat.reduit;   // plein écran, hors du repère de la toile
    // Devant les autres sans déplacer le nœud : une page encadrée se rechargerait.
    function devant() {
      if (racine.classList.contains("rl-derriere")) COMMUN.retirer(cadre);
      for (const c of parent.querySelectorAll(":scope > .rl-couche")) c.classList.toggle("rl-derriere", c !== racine);
      suivreRetour();
    }
    // Revenir aux icônes ne ferme rien. Une ancienne fenêtre posée sur
    // la grille redevient visible dès que la toile bouge, à sa place exacte.
    function accueil() {
      if (!cadre.isConnected || hote !== "activite") return;
      pause();
      COMMUN.retirer(cadre);
      racine.inert = true;
      racine.style.visibility = "hidden";
      // Sinon, déplacer la toile ferait surgir un plein écran.
      if (etat.grand) { etat.grand = false; afficherCadre(); }
      indiquer();
    }
    function montrer() {
      if (!racine.inert) return;
      racine.inert = false;
      suivreRetour();
      racine.style.visibility = "";
      indiquer();
    }
    etat.ancrages ||= {};
    function projeter(plan, x, y, z, cadrer) {
      if (plein) return;
      const changement = camera?.plan !== plan;
      if (plan !== "atlas" || x || y || z !== 1) montrer();
      camera = {plan, x, y, z, cadrer};
      if (!enGrand()) COMMUN.deplacer(monde, x, y, z);
      if (cadre.isConnected && (changement || !rect || rejoindre)) {
        placer();
        if (rect) gestes.remplir();
      }
    }
    function placer(souhait) {
      if (plein || !camera || !cadre.isConnected) return;
      const {plan, x, y, z, cadrer} = camera;
      const W = racine.clientWidth, H = racine.clientHeight;
      if (!W || !H) return;
      const compact = W < 700;
      const {w, h} = dimensions?.(W, H) || {w: compact ? 320 : 540, h: compact ? 456 : 494};
      const precedente = etat.ancrages[plan];
      // En vue d’ensemble de Systèmes sur téléphone, le schéma est en haut,
      // au-dessus du sélecteur des branches. Viser le schéma dans ce cas.
      const cible = centre && z < .25 ? centre : {x: (W/2 - x) / z, y: (H/2 - y) / z};
      rect = souhait || precedente || {
        // Réserver la grille à l’accueil. La première fenêtre a sa place à droite.
        x: plan === "atlas" ? W + 32 + rang * (w + 32) : cible.x - w / 2,
        y: plan === "atlas" ? (H - h) / 2 : cible.y - h / 2,
        w, h,
      };
      etat.ancrages[plan] = rect;
      if (!precedente) enregistrer();
      if (enGrand()) {
        rejoindre = false;
        monde.style.transform = "";
        Object.assign(cadre.style, {left: "", top: "", width: "", height: ""});
        return;
      }
      Object.assign(cadre.style, {left: rect.x + "px", top: rect.y + "px",
        width: etat.reduit ? "max-content" : rect.w + "px", height: etat.reduit ? "auto" : rect.h + "px"});
      if (!rejoindre) return;
      rejoindre = false;
      // Un appui sur l'icône retrouve le panneau éloigné en déplaçant
      // la caméra, sans déplacer le panneau ni le contraindre à l'écran.
      const largeur = etat.reduit ? cadre.offsetWidth : rect.w, hauteur = etat.reduit ? cadre.offsetHeight : rect.h;
      // Au téléphone, les barres du QG couvrent le haut et le bas de la toile.
      const bord = (n, cote, sinon) => compact ? document.querySelector(n)?.getBoundingClientRect()[cote] ?? sinon : sinon;
      const toile = racine.getBoundingClientRect();
      const cache = Math.max(0, bord(".rb-tete", "bottom", 0) - toile.top);
      const bas = Math.min(H, bord(".rb-onglets", "top", Infinity) - toile.top), libre = bas - cache;
      const gauche = x + rect.x * z, haut = y + rect.y * z;
      if (gauche < 0 || haut < cache || gauche + largeur*z > W || haut + hauteur*z > bas || (z < .55 && !etat.reduit)) {
        const zoom = etat.reduit ? z : Math.min(1, (W - 32) / largeur, (libre - 16) / hauteur);
        if (zoom > 0) cadrer(W/2 - (rect.x + largeur/2)*zoom, cache + libre/2 - (rect.y + hauteur/2)*zoom, zoom);
      }
    }
    function poignee(n, redimensionne) {
      const adapter = (r, dx, dy) => placer(redimensionne
        ? {...r, w: Math.max(304, r.w + dx), h: Math.max(300, r.h + dy)}
        : {...r, x: r.x + dx, y: r.y + dy});
      glisser(n, e => {
        if (!rect || enGrand() || (!redimensionne && e.target.closest("button,a"))) return;
        const r = saisi = rect;
        return {bouger: (x, y) => adapter(r, x / camera.z, y / camera.z), fin: enregistrer};
      });
      n.onkeydown = e => {
        if (!rect || enGrand() || e.target !== n || !e.key.startsWith("Arrow")) return;
        e.preventDefault();
        adapter(rect, ({ArrowLeft:-16, ArrowRight:16})[e.key] || 0, ({ArrowUp:-16, ArrowDown:16})[e.key] || 0);
        enregistrer();
      };
    }
    function fermer() {
      pause();
      rejoindre = false;
      etat.ouvert = etat.reduit = etat.grand = false;
      montrerEtat();
      enregistrer();
      cadre.remove(); COMMUN.retirer(cadre);
      indiquer();
      // Si on ferme depuis la zone de travail, éviter de laisser une toile vide.
      if (camera?.plan === "atlas") {
        const {x, y, z} = camera, {clientWidth:w, clientHeight:h} = racine;
        const cx = x + w*z/2, cy = y + h*z/2;
        if (cx < 0 || cx > w || cy < 0 || cy > h) camera.cadrer(0, 0, 1);
      }
      gestes.vider?.();
      if (origine?.isConnected) origine.focus({preventScroll:true});
      else document.querySelector(`[data-atlas="site:${id}"]`)?.focus({preventScroll:true});
      fermerApp?.();
    }
    function revenir() {
      if (!etat.reduit && gestes.echap?.()) return;
      if (enGrand()) agrandir.click(); else fermer();
    }
    // Retour (navigateur ou téléphone) agit sur la fenêtre passée devant en dernier.
    function suivreRetour() {
      if (!fermerApp) COMMUN.couche(cadre, () => cadre.isConnected && !racine.inert, revenir);
    }
    const reduire = bouton("Collapse", () => {
      etat.reduit = rejoindre = true;
      pause();
      afficherCadre();
      titre.focus({preventScroll:true});
    }, dessins.moins);
    const agrandir = bouton("Full screen", () => {
      etat.grand = !etat.grand;
      rejoindre = !etat.grand;
      afficherCadre();
    }, dessins.agrandir);
    // Réduite, la fenêtre entière est le bouton qui la rouvre.
    function montrerEtat() {
      const grand = enGrand();
      corps.hidden = reduire.hidden = agrandir.hidden = !!etat.reduit;
      taille.hidden = !!etat.reduit || grand;
      nommer(agrandir, grand ? "Exit full screen" : "Full screen");
      agrandir.replaceChildren(icone(grand ? dessins.retrecir : dessins.agrandir));
      if (!plein) for (const [n, c] of [[racine, "rl-agrandie"], [cadre, "rl-plein"]]) n.classList.toggle(c, grand);
      if (etat.reduit) { titre.setAttribute("role", "button"); titre.tabIndex = 0; }
      else { titre.removeAttribute("role"); titre.removeAttribute("tabindex"); }
      cadre.classList.toggle("rl-reduite", !!etat.reduit);
    }
    function afficherCadre() {
      montrerEtat();
      if (camera && !plein && !enGrand()) COMMUN.deplacer(monde, camera.x, camera.y, camera.z);
      placer();
      enregistrer();
    }
    const quitter = COMMUN.boutonFermer(fermer, "Close " + nom);
    if (plein) {
      tete.append(quitter);
      cadre.append(tete, erreur, corps);
    } else {
      tete.tabIndex = 0;
      tete.setAttribute("role", "group");
      nommer(tete, "Use the arrow keys to move the window");
      tete.append(icone(trait), titre, ...actions, reduire, agrandir, quitter);
      cadre.append(tete, erreur, corps, taille);
      poignee(tete, false);
      tete.onclick = e => {
        if (etat.reduit && (rect === saisi || !e.detail) && !e.target.closest("button,a")) ouvrir();
      };
      titre.onkeydown = e => {
        if (!etat.reduit || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        ouvrir();
      };
      poignee(taille, true);
    }
    cadre.addEventListener("pointerdown", e => {
      if (!e.target.closest("dialog[open]")) devant();
    }, true);
    cadre.onkeydown = e => {
      e.stopPropagation();
      if (e.key === "Escape" && !e.defaultPrevented && !e.target.closest("dialog[open]")) revenir();
    };
    // Le zoom de la toile principale reste accessible au-dessus de la fenêtre.
    if (!plein) cadre.addEventListener("wheel", e => {
      if (!camera || enGrand() || (!e.ctrlKey && !e.metaKey && !tete.contains(e.target))) return;
      e.preventDefault();
      e.stopPropagation();
      const {x, y, z, cadrer} = camera;
      if (!e.ctrlKey && !e.metaKey) return cadrer(x - e.deltaX, y - e.deltaY, z);
      const r = racine.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
      const k = Math.min(2.2, Math.max(.25, z * Math.exp(-e.deltaY / 240))) / z;
      cadrer(px - (px-x)*k, py - (py-y)*k, z*k);
    }, {capture:true, passive:false});
    function ouvrir(restaurer = false, cible) {
      if (cible !== undefined) gestes.selectionner?.(cible);
      if (!cadre.isConnected || (plein && racine.inert && !restaurer)) origine = document.activeElement;
      if (!cadre.isConnected) (plein ? racine : monde).append(cadre);
      rejoindre = !restaurer || hote === "systemes";
      if (rejoindre) { montrer(); devant(); }
      else accueil();
      etat.ouvert = true;
      indiquer();
      if (!restaurer) etat.reduit = false;
      afficherCadre();
      if (!restaurer) cadre.focus({preventScroll:true});
      if (rect || (plein && !restaurer)) gestes.remplir();
    }
    function ouverte() { return cadre.isConnected && ((!plein && fermerDepuisAccueil) || !racine.inert); }
    function indiquer() {
      if (hote !== "activite") return;
      for (const b of document.querySelectorAll(`[data-fenetre="${id}"]`)) b.setAttribute("aria-expanded", String(ouverte()));
    }
    const gestes = contenu({
      cadre, corps, erreur, etat, enregistrer, devant, afficherCadre, tete, quitter,
      get camera() { return camera && enGrand() ? {...camera, x: 0, y: 0, z: 1} : camera; },
      get rect() { return rect && enGrand() ? {x: 0, y: 0, w: racine.clientWidth, h: racine.clientHeight} : rect; },
    });
    if (etat.ouvert) ouvrir(true);
    return {
      projeter, accueil, ouvrir:cible => ouvrir(false, cible),
      basculer:() => ouverte() ? fermer() : ouvrir(),
      ouverte,
      derriere:() => racine.classList.contains("rl-derriere"),
      demonter() {
        gestes.demonter?.();
        pause();
        cadre.remove(); COMMUN.retirer(cadre);
        racine.remove();
      },
    };
  }

  const applis = new Map(), montees = new Map();
  function demonter() {
    for (const f of montees.values()) f.demonter();
    montees.clear();
  }
  return {
    icone,
    el, icone, nommer, bouton, glisser, rangement, creer, dessins, demonter,
    definir(id, trait, monter) { applis.set(id, {icone: trait, monter}); },
    a: id => applis.has(id),
    trait: id => applis.get(id).icone,
    // La toile Systèmes ne porte que Reels.
    monter(hote, parent, centre) {
      demonter();
      for (const [id, a] of applis) if (hote === "activite" || id === "reels") montees.set(id, a.monter(hote, parent, centre));
    },
    montee:() => !!montees.size,
    // Celle de devant en dernier : c'est elle que Retour doit fermer.
    projeter(...args) { for (const f of [...montees.values()].sort((a, b) => b.derriere() - a.derriere())) f.projeter(...args); },
    accueil() { for (const f of montees.values()) f.accueil(); },
    ouvrir: (id, cible) => montees.get(id)?.ouvrir(cible),
    basculer: id => montees.get(id)?.basculer(),
    ouverte: id => !!montees.get(id)?.ouverte(),
  };
})();
