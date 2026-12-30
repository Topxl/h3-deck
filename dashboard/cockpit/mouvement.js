/* Les mouvements que mouvement.css ne sait pas faire seul : la pastille d'un choix qui glisse. */
window.MOUVEMENT = (() => {
  "use strict";
  const jeton = (nom) => getComputedStyle(document.body).getPropertyValue("--" + nom).trim();
  const calme = () => matchMedia("(prefers-reduced-motion:reduce)").matches;

  const GROUPE = ".ui-segments, .rb-onglets, [role='tablist']", CHOISI = ":is([aria-current='page'], [aria-pressed='true'], [aria-selected='true'])";
  const enCours = new WeakMap();
  const choisi = (g) => g.querySelector(":scope > " + CHOISI);
  document.addEventListener("click", (e) => {
    const g = e.target.closest?.(GROUPE), b = g && !calme() && choisi(g), r = b && b.getBoundingClientRect();
    if (!r?.width) return;
    // un second appui repart de là où la pastille se trouve
    const course = enCours.get(g), m = course && new DOMMatrix(getComputedStyle(g, "::before").transform);
    const avant = { x: r.x + (m ? m.e : 0), y: r.y + (m ? m.f : 0), l: r.width * (m ? m.a : 1) };
    const s = getComputedStyle(b), fond = course ? course.fond : s.backgroundImage === "none" ? s.backgroundColor : s.backgroundImage, rayon = s.borderRadius;
    if (/^rgba\(.*, 0\)$|^transparent$/.test(fond)) return;
    const nom = g.getAttribute("aria-label"), rang = [...g.children].indexOf(b), autre = [...g.children].find((x) => x !== b && x.localName === b.localName);
    const encre = [autre && getComputedStyle(autre).color, s.color];
    requestAnimationFrame(() => {
      // certaines vues redessinent leur rangée au clic : on la retrouve par son nom
      const ici = g.isConnected ? g : nom && [...document.querySelectorAll(GROUPE)].find((x) => x.getAttribute("aria-label") === nom);
      const apres = ici && choisi(ici);
      if (!apres || apres === b) return;
      const a = apres.getBoundingClientRect(), cadre = ici.getBoundingClientRect();
      if (!a.width) return;
      enCours.get(ici)?.a.cancel();
      const pose = { "--glisse": fond, "--gr": rayon, "--gx": a.x - cadre.x - ici.clientLeft + ici.scrollLeft + "px", "--gy": a.y - cadre.y - ici.clientTop + "px", "--gl": a.width + "px", "--gh": a.height + "px" };
      if (getComputedStyle(ici).position === "static") pose.position = "relative"; // la barre du bas, elle, reste fixée
      for (const k in pose) ici.style.setProperty(k, pose[k]);
      ici.dataset.glisse = "";
      const va = ici.animate([{ transform: `translate(${avant.x - a.x}px, ${avant.y - a.y}px) scaleX(${avant.l / a.width})` }, { transform: "none" }],
        { pseudoElement: "::before", duration: window.COMMUN.jeton("d-vite"), easing: jeton("m-sortie") });
      enCours.set(ici, { a: va, fond });
      // les mots changent de couleur au passage de la pastille, pas avant
      [apres, ici.children[rang]].forEach((x, i) => x && encre[i] && [x, ...x.querySelectorAll("span, b, svg")].forEach((n) =>
        n.animate([{ color: encre[i] }, {}], { duration: window.COMMUN.jeton("d-vite"), easing: jeton("m-sortie") })));
      va.onfinish = va.oncancel = () => {
        if (enCours.get(ici)?.a !== va) return;
        enCours.delete(ici); delete ici.dataset.glisse;
        for (const k in pose) ici.style.removeProperty(k);
      };
    });
  }, true);

  /* tout bouton qui déplie (aria-expanded) sans <details> : ce qu'il ouvre arrive en fondu, même si la vue s'est redessinée */
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[aria-expanded='false']:not(.carte-noeud, [aria-haspopup], [popovertarget])");
    if (!b || calme()) return;
    requestAnimationFrame(() => {
      const ici = b.isConnected ? b : document.activeElement;
      if (ici?.getAttribute("aria-expanded") !== "true") return;
      const projet = ici.closest(".ch-projet-tete"), premier = document.getElementById(ici.getAttribute("aria-controls")) || ici.nextElementSibling || ici.parentElement.nextElementSibling;
      const corps = projet ? [...projet.parentElement.children].slice(1) : [premier];
      for (const x of corps) if (x && !x.matches("[popover], dialog, [aria-expanded], .bl-piste")) x.animate([{ opacity: 0, translate: "0 " + -window.COMMUN.jeton("f8") + "px" }, {}], { duration: window.COMMUN.jeton("d-vite"), easing: jeton("m-sortie") });
    });
  }, true);

  /* une fenêtre fabriquée pour l'occasion ne quitte la page qu'une fois effacée */
  const partir = (el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)).then(() => el.remove());

  return { partir, jeton };
})();
