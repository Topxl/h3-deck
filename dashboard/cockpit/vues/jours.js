/* Usage : jours passés. Une barre (chevrons, date) au-dessus d'une piste de 3 jours : la veille à gauche, le jour affiché
   au centre, le lendemain à droite. Le jour suit le doigt (translateX en direct) ; au lâcher, un ressort l'amène au bord
   ou le ramène. Glisser vers la droite = la veille entre par la gauche ; vers la gauche = le lendemain entre par la droite.
   Chevrons et toucher sur la date jouent la même transition. Le premier jour est hier : aujourd'hui se lit en
   haut de la page. Les jours voisins sont construits d'avance (aucun blanc pendant le glissé).
   Pendant le mouvement : les chiffres du jour qui entre défilent de ceux du jour qu'on quitte vers les siens, les barres
   s'étirent (scaleX), la hauteur de la fenêtre suit, la date se fond. transform et opacity seulement, hors la hauteur de la
   fenêtre (rien ne vient en dessous). prefers-reduced-motion : on change de jour sans mouvement.
   Données : `d.jours` (historique.py, embarqué dans l'instantané, 30 jours). Une donnée sans relevé ce jour-là
   dit « pas de relevé ce jour-là » : aucun chiffre n'est reconstitué.
   Un clic ou un doigt qui arrive en plein mouvement ne le coupe pas : le jour d'arrivée devient le jour courant et la suite
   repart de la position et de la vitesse du moment (aucun saut). Pour l'épreuve : data-etat (repos | suivi | anim) et data-jour sur .jr-usage ; data-jour change dès que la cible est connue. */
(function () {
  "use strict";
  window.VUES = window.VUES || {};

  const SEUIL_X = 60;      // distance horizontale minimale d'un glissé, en px
  const RAPPORT = 2;       // le mouvement doit être 2 fois plus horizontal que vertical : un défilement ne change jamais de jour
  const VERROU = 10;       // px de mouvement avant de savoir si le geste est horizontal
  const ELAN = 500;        // px/s : un coup de doigt vif change de jour même court
  const ELAN_MIN = 30;     // distance minimale d'un coup de doigt, mesurée sur tout le trajet du doigt
  const ECART = 13;        // px entre deux jours (= gap de la grille)
  const RESSORT = { w: 30, z: 0.8 };   // pulsation (rad/s) et amortissement : ~270 ms, dépassement de 1,5 %
  const ABSENT = "no report for that day";
  const NS = "http://www.w3.org/2000/svg";
  const HTML = "http://www.w3.org/1999/xhtml";
  const TOK = /\d+(?:[.,]\d+)?/g;

  const iso = (t) => t.toISOString().slice(0, 10);
  const avant = (jour, n) => { const t = new Date(jour + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() - n); return iso(t); };
  const libDate = (jour) => new Date(jour + "T12:00:00Z").toLocaleDateString("en-GB",
    { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(/^./, (c) => c.toUpperCase());
  const virg = (x) => String(x);
  const pl = (n, m) => n + " " + m + (n > 1 ? "s" : "");
  const lerp = (a, b, p) => a + (b - a) * p;
  const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
  const reduit = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* résistance au bord (hier, 30e jour) : le contenu suit à moitié et plafonne à 56 px */
  const caoutchouc = (dx) => Math.sign(dx) * 56 * Math.tanh((0.5 * Math.abs(dx)) / 56);

  function chevron(sens) {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", sens < 0 ? window.QG_ICONES.retour : window.QG_ICONES.suivant);
    s.appendChild(p);
    return s;
  }

  /* « Conso du jour » d'un jour passé : pas de budget ni de projection (jamais relevés), donc le jour est
     comparé à la moyenne des jours relevés. Chaque donnée absente le dit. */
  function panConsoJour(o, B, e, stats) {
    const q = e && e.quota, cats = (e && e.categories) || [], r = e && e.openrouter;
    if (!q && !cats.length && !r) return B.panneau(o, "Daily usage", "horloge", null, o.h("p", { class: "rb-note", text: ABSENT }));
    const jauge = (nom, texte, plein, repere, titreRepere, titre) => o.h("div", { class: "rb-conso-ligne", title: titre || null },
      o.h("div", { class: "rb-conso-lib" }, o.h("span", { text: nom }), o.h("b", { text: texte })),
      o.h("div", { class: "rb-jauge", role: "img", "aria-label": nom + " : " + texte },
        o.h("i", { style: "width:" + Math.max(1, Math.min(100, plein)) + "%" }),
        repere != null ? o.h("u", { style: "left:" + Math.min(100, repere) + "%", title: titreRepere }) : null));
    const corps = [];
    if (q) {
      const echelle = stats.max || 1;
      corps.push(jauge("That day", B.pct1(q.utilise), (100 * q.utilise) / echelle,
        stats.moy != null ? (100 * stats.moy) / echelle : null, "Average for reported days: " + B.pct1(stats.moy),
        pl(q.releves, "report") + (q.trou_h >= 1 ? ", " + virg(q.trou_h) + " h without data" : "")));
      corps.push(jauge("Week", B.pct1(q.sem_fin), q.sem_fin, null, null, "Weekly quota at end of day"));
      const courbe = B.courbeConso({ courbe: q.courbe }, "for that day");
      if (courbe) corps.push(o.h("div", { class: "rb-courbe-bloc" }, courbe));
      if (stats.moy != null) corps.push(o.h("div", { class: "rb-pied", text: "Average " + B.pct1(stats.moy) + " / day" }));
    } else {
      corps.push(o.h("p", { class: "rb-note", text: "Claude quota: " + ABSENT }));
    }
    const orl = o.h("div", { class: "jr-or" }, o.h("span", { class: "po-pu-pt" }), o.h("span", { class: "po-pu-nom", text: "OpenRouter" }),
      o.h("span", { class: "po-pu-sep", text: "·" }),
      o.h("span", { class: "po-pu-val", text: r ? window.POSTE.usd(r.usd) + " · " + pl(r.appels, "request") : ABSENT }));
    corps.push(orl);
    if (cats.length || q) {
      const catLigne = (c) => o.h("details", { class: "rb-cat" },
        o.h("summary", {}, o.h("span", { text: c.lib }),
          o.h("span", { class: "rb-cat-barre" }, o.h("i", { style: "width:" + Math.max(3, c.part) + "%" })),
          o.h("b", { text: c.part + " %" })),
        c.modeles.length ? o.h("p", { class: "rb-cat-det", text: c.modeles.map((m) => m.m + " " + m.part + " %").join(" · ") }) : null);
      const kv = (nom, val) => o.h("div", {}, o.h("dt", { text: nom }), o.h("dd", { text: val }));
      corps.push(o.h("details", { class: "rb-detail" }, o.h("summary", { text: "Details" }),
        cats.length ? o.h("div", { class: "rb-cats" }, o.h("div", { class: "rb-cats-t", text: "Usage sources for that day" }), cats.map(catLigne)) : null,
        q ? o.h("dl", { class: "rb-kv rb-conso-kv" }, kv("Weekly quota in the morning", B.pct1(q.sem_debut)), kv("Reports", String(q.releves))) : null));
    }
    const trou = q && q.trou_h >= 1
      ? o.h("span", { text: "gap: " + virg(q.trou_h) + " h", title: "Actual usage may be higher during hours without data" }) : null;
    return B.panneau(o, "Daily usage", "horloge", trou, ...corps);
  }

  function stats(liste) {
    const v = Object.values(liste).map((e) => e.quota && e.quota.utilise).filter((x) => x != null);
    return v.length ? { moy: v.reduce((a, b) => a + b, 0) / v.length, max: Math.max(...v) * 1.1 } : { moy: null, max: 0 };
  }

  /* ---- chiffres et barres qui glissent d'un jour à l'autre ---- */

  /* Relève dans une vue les chiffres (feuilles de texte à chiffres) et les barres (largeur en %), chacun sous une clé
     de position : même parent, même balise, même gabarit de texte, Nième occurrence. Deux vues se jumellent par clé. */
  function relever(vue) {
    const textes = new Map(), barres = new Map(), n = new Map();
    const compte = (cle) => { const k = (n.get(cle) || 0) + 1; n.set(cle, k); return cle + "|" + k; };
    const it = document.createTreeWalker(vue, NodeFilter.SHOW_ELEMENT);
    for (let e = it.nextNode(); e; e = it.nextNode()) {
      if (e.namespaceURI !== HTML || !e.parentElement) continue;
      const pc = String(e.parentElement.className);
      if (e.tagName === "I" && /rb-jauge|rb-cat-barre/.test(pc) && e.style.width.endsWith("%")) {
        barres.set(compte("b|" + pc), { el: e, w: parseFloat(e.style.width) });
        continue;
      }
      if (e.childNodes.length !== 1 || e.firstChild.nodeType !== 3) continue;
      const txt = e.firstChild.nodeValue;
      if (txt.length > 60 || !/\d/.test(txt) || e.closest(".jr-date")) continue;
      const nums = [...txt.matchAll(TOK)].map((m) => ({ v: parseFloat(m[0].replace(",", ".")),
        dec: (m[0].split(/[.,]/)[1] || "").length, sep: m[0].includes(",") ? "," : "." }));
      textes.set(compte("t|" + pc + "|" + e.tagName + "|" + e.className + "|" + txt.replace(TOK, "#")), { noeud: e.firstChild, txt, nums });
    }
    return { textes, barres };
  }

  /* Prépare le passage de la vue A (qu'on quitte) à la vue B (qui entre). `appliquer(p)` règle B entre les valeurs de A
     (p = 0) et les siennes (p = 1) ; `fin()` rend à B ses textes et ses largeurs exacts. Rien n'est jumelé : null. */
  function morph(A, B) {
    if (!A || !B) return null;
    const a = relever(A), b = relever(B), textes = [], barres = [];
    for (const [cle, y] of b.textes) { const x = a.textes.get(cle); if (x && x.nums.length === y.nums.length) textes.push([x, y]); }
    for (const [cle, y] of b.barres) { const x = a.barres.get(cle); if (x && y.w > 0) barres.push([x, y]); }
    if (!textes.length && !barres.length) return null;
    let dernier = -1;
    return {
      appliquer(p) {
        p = clamp(p, 0, 1);
        if (p === dernier) return;
        dernier = p;
        for (const [x, y] of textes) {
          let s;
          if (p <= 0) s = x.txt;
          else if (p >= 1) s = y.txt;
          else {
            let k = 0;
            s = y.txt.replace(TOK, () => { const u = x.nums[k], w = y.nums[k]; k++;
              return lerp(u.v, w.v, p).toFixed(w.dec).replace(".", w.sep); });
          }
          if (y.noeud.nodeValue !== s) y.noeud.nodeValue = s;
        }
        for (const [x, y] of barres) y.el.style.transform = p >= 1 ? "" : "scaleX(" + (lerp(x.w, y.w, p) / y.w).toFixed(4) + ")";
      },
      fin() {
        for (const [, y] of textes) if (y.noeud.nodeValue !== y.txt) y.noeud.nodeValue = y.txt;
        for (const [, y] of barres) y.el.style.transform = "";
        dernier = -1;
      },
    };
  }

  /* Ressort amorti (pas fixe de 1/240 s) de `de` vers `vers`, parti avec la vitesse du doigt `v0` (px/s). */
  function ressort(de, vers, v0, suite, fini) {
    let x = de, v = v0, t0 = null, debut = 0, id = 0, vivant = true;
    const k = RESSORT.w * RESSORT.w, c = 2 * RESSORT.z * RESSORT.w;
    const pas = (ts) => {
      if (!vivant) return;
      if (t0 == null) { t0 = ts - 1000 / 60; debut = ts; }
      let dt = Math.min((ts - t0) / 1000, 1 / 20);
      t0 = ts;
      while (dt > 1e-6) { const h = Math.min(dt, 1 / 240); v += (-k * (x - vers) - c * v) * h; x += v * h; dt -= h; }
      if ((Math.abs(x - vers) < 0.35 && Math.abs(v) < 12) || ts - debut > 500) { vivant = false; suite(vers); fini(); return; }
      suite(x);
      id = requestAnimationFrame(pas);
    };
    id = requestAnimationFrame(pas);
    return { stop() { vivant = false; cancelAnimationFrame(id); }, v: () => v };
  }

  /* Rend la barre, puis la fenêtre qui porte la piste des 3 jours. */
  const MIN = 1;   // hier
  function monter(d, o) {
    const J = d.jours || { auj: iso(new Date()), max: 0, liste: {} };
    const B = window.PANNEAUX;
    const st = stats(J.liste);
    const max = J.max || 0;
    let decalage = MIN;
    let etat = "repos";                          // repos | suivi (doigt posé) | anim (ressort en cours)
    let ctx = null, anim = null, t = null;
    let noeuds = { g: null, c: null, d: null };   // vues posées dans la piste : g = la veille, c = le jour, d = le lendemain
    let slots = { g: null, d: null };             // décalage (jours avant aujourd'hui) que porte chaque voisin posé
    const vues = new Map();                      // décalage -> vue construite

    const prec = o.h("button", { type: "button", class: "jr-chev ui-btn icone calme", title: "Previous day", "aria-label": "Previous day" }, chevron(-1));
    const suiv = o.h("button", { type: "button", class: "jr-chev ui-btn icone calme", title: "Next day", "aria-label": "Next day" }, chevron(1));
    const date = o.h("button", { type: "button", class: "jr-date ui-btn calme", title: "Back to yesterday" });
    const barre = o.h("div", { class: "jr-barre" }, prec, date, suiv);
    const piste = o.h("div", { class: "jr-piste" });
    const fenetre = o.h("div", { class: "jr-fenetre" }, piste);
    const racine = o.h("div", { class: "jr-usage", "data-etat": "repos" }, barre, fenetre);

    const mettreEtat = (e) => {
      // un jour plus court ne raccourcit pas la page : en bas de page, la barre sauterait sous le doigt
      if (e !== "repos") racine.style.minHeight = racine.getBoundingClientRect().height + "px";
      etat = e; racine.dataset.etat = e;
    };

    function vue(n) {
      let v = vues.get(n);
      if (v) return v;
      v = o.h("div", { class: "jr-vue", "data-jour": avant(J.auj, n) });
      const e = J.liste[avant(J.auj, n)];
      v.append(...[panConsoJour(o, B, e, st), B.panVeille(o, e)].filter(Boolean));
      vues.set(n, v);
      return v;
    }

    /* Pose dans la piste le jour `c` et ses voisins `g` (la veille) et `d` (le lendemain). Un voisin pas encore construit
       est laissé de côté sauf `construire` : le pré-chargement se fait à l'écart (planifier). */
    function poser(c, g, dr, construire) {
      const voisin = (n) => (n == null ? null : construire || vues.has(n) ? vue(n) : null);
      const ng = voisin(g), nc = vue(c), nd = voisin(dr);
      noeuds = { g: ng, c: nc, d: nd };
      slots = { g: ng ? g : null, d: nd ? dr : null };
      const voulu = [ng, nc, nd];
      for (const e of [...piste.children]) if (!voulu.includes(e)) e.remove();
      voulu.forEach((e, i) => {
        if (!e) return;
        if (e.parentNode !== piste) piste.append(e);
        e.classList.toggle("jr-g", i === 0);
        e.classList.toggle("jr-c", i === 1);
        e.classList.toggle("jr-d", i === 2);
        e.inert = i !== 1;
      });
    }
    const repos = (construire) => poser(decalage, decalage < max ? decalage + 1 : null, decalage > MIN ? decalage - 1 : null, construire);
    const planifier = () => (window.requestIdleCallback || ((f) => setTimeout(f, 60)))(() => { if (etat === "repos") repos(true); }, { timeout: 500 });

    /* ---- la date : deux couches dans la même case, la nouvelle se fond dans l'ancienne ---- */
    function couche(n) {
      const jour = avant(J.auj, n);
      return o.h("span", { class: "jr-dc" + (n > MIN ? " jr-dc-a" : ""), "aria-hidden": "true" }, o.h("b", { text: libDate(jour) }),
        o.h("small", { text: n === 1 ? "hier" : "il y a " + n + " j" }));
    }
    function majDate(n, animer) {
      date.classList.toggle("on", n > MIN);
      date.setAttribute("aria-label", libDate(avant(J.auj, n)) + (n > MIN ? ", back to yesterday" : ", yesterday"));
      prec.disabled = n >= max;
      suiv.disabled = n <= MIN;
      const anciennes = [...date.querySelectorAll(".jr-dc")];
      const nouvelle = couche(n);
      date.append(nouvelle);
      if (!animer) { anciennes.forEach((x) => x.remove()); return; }
      nouvelle.animate([{ opacity: 0 }, { opacity: 1 }], { duration: window.COMMUN.jeton("d-moyen"), easing: window.MOUVEMENT.jeton("m-sortie"), fill: "backwards" });
      for (const x of anciennes) {                 // une couche encore en fondu repart de son opacité du moment, sans à-coup
        const o0 = getComputedStyle(x).opacity;
        x.getAnimations().forEach((b) => b.cancel());
        const a = x.animate([{ opacity: o0 }, { opacity: 0 }], { duration: window.COMMUN.jeton("d-moyen"), easing: window.MOUVEMENT.jeton("m-sortie"), fill: "forwards" });
        a.onfinish = () => x.remove();
      }
    }

    /* ---- un déplacement : mesures, chiffres jumelés, hauteur épinglée ---- */
    function debut(saut, garde) {
      let g = decalage < max ? decalage + 1 : null, d = decalage > MIN ? decalage - 1 : null;
      for (const n of [garde, saut]) {             // le jour qu'on quitte reste en place, la destination passe après lui
        if (n == null) continue;
        if (n > decalage) g = n;
        else if (n < decalage) d = n;
      }
      poser(decalage, g, d, true);
      const H = (e) => (e ? e.getBoundingClientRect().height : 0);
      ctx = { L: piste.getBoundingClientRect().width + ECART, hc: H(noeuds.c), hg: H(noeuds.g), hd: H(noeuds.d),
        aG: !!noeuds.g, aD: !!noeuds.d, slotG: slots.g, slotD: slots.d, mg: morph(noeuds.c, noeuds.g), md: morph(noeuds.c, noeuds.d),
        off: 0, cible: decalage };
      fenetre.style.height = ctx.hc + "px";
      if (ctx.mg) ctx.mg.appliquer(0);
      if (ctx.md) ctx.md.appliquer(0);
    }
    function decaler(off) {
      const c = ctx;
      c.off = off;
      piste.style.transform = "translate3d(" + off.toFixed(2) + "px,0,0)";
      const pg = clamp(off / c.L, 0, 1), pd = clamp(-off / c.L, 0, 1);
      if (c.mg) c.mg.appliquer(pg);
      if (c.md) c.md.appliquer(pd);
      const h = off >= 0 ? lerp(c.hc, c.aG ? c.hg : c.hc, pg) : lerp(c.hc, c.aD ? c.hd : c.hc, pd);
      fenetre.style.height = h.toFixed(2) + "px";
    }
    function finir(cible) {
      const c = ctx;
      anim = null;
      if (c.mg) c.mg.fin();
      if (c.md) c.md.fin();
      piste.style.transform = "";
      decalage = cible;
      repos(false);
      fenetre.style.height = "";
      racine.dataset.jour = avant(J.auj, decalage);
      mettreEtat("repos");
      ctx = null;
      planifier();
    }
    function animer(de, vers, v0) {
      mettreEtat("anim");
      anim = ressort(de, vers, v0, decaler, () => finir(ctx.cible));
    }
    /* Un mouvement est en cours et on le reprend (clic, doigt posé) : son jour d'arrivée devient le jour courant et tout reste
       où l'œil le voit, sans saut. Rend où en est la piste (`off`, par rapport au nouveau jour), sa vitesse et le jour quitté. */
    function enchainer() {
      const c = ctx, v = anim.v(), quitte = decalage;
      anim.stop();
      anim = null;
      if (c.mg) c.mg.fin();
      if (c.md) c.md.fin();
      const sens = c.cible > quitte ? 1 : c.cible < quitte ? -1 : 0;
      decalage = c.cible;
      return { off: c.off - sens * c.L, v, garde: sens ? quitte : null };
    }

    /* Change de jour (chevron, date) avec la même transition qu'un glissé ; en plein mouvement, la suite part de là où il en est. */
    function vers(cible) {
      cible = clamp(cible, MIN, max);
      const base = etat === "anim" ? ctx.cible : decalage;
      if (etat === "suivi" || cible === base) return;
      racine.dataset.jour = avant(J.auj, cible);
      if (reduit()) { majDate(cible, false); decalage = cible; repos(true); return; }
      const reprise = etat === "anim" ? enchainer() : null;
      majDate(cible, true);
      debut(cible, reprise && reprise.garde);
      ctx.cible = cible;
      if (reprise) decaler(reprise.off);
      animer(reprise ? reprise.off : 0, (cible > decalage ? 1 : -1) * ctx.L, reprise ? reprise.v : 0);
    }
    const aller = (n) => vers((etat === "anim" ? ctx.cible : decalage) + n);
    prec.addEventListener("click", () => aller(1));
    suiv.addEventListener("click", () => aller(-1));
    date.addEventListener("click", () => vers(MIN));

    /* ---- le glissé : le jour suit le doigt, le ressort prend le relais au lâcher ---- */
    const defilableX = (n) => {
      for (; n && n !== racine; n = n.parentElement) {
        const s = getComputedStyle(n);
        if ((s.overflowX === "auto" || s.overflowX === "scroll") && n.scrollWidth > n.clientWidth + 1) return true;
      }
      return false;
    };
    const vitesse = (g, fin) => {
      const h = g.histo, a = h[0], b = h[h.length - 1];
      if (h.length < 2 || fin - b[0] > 80 || b[0] <= a[0]) return 0;
      return clamp(((b[1] - a[1]) / (b[0] - a[0])) * 1000, -3000, 3000);
    };
    /* `tot` = le trajet entier du doigt (le décalage de départ compris) : c'est lui qui décide, pas le suivi à l'écran. */
    function lacher(tot, vit) {
      const sens = tot > 0 ? 1 : -1;
      const existe = sens > 0 ? ctx.aG : ctx.aD;
      const assez = Math.abs(tot) >= SEUIL_X || (Math.abs(tot) >= ELAN_MIN && Math.sign(vit) === sens && Math.abs(vit) >= ELAN);
      if (existe && assez && ctx.off * sens >= 0) {
        ctx.cible = sens > 0 ? ctx.slotG : ctx.slotD;
        racine.dataset.jour = avant(J.auj, ctx.cible);
        majDate(ctx.cible, true);
        animer(ctx.off, sens * ctx.L, vit);
      } else {
        ctx.cible = decalage;
        animer(ctx.off, 0, vit);
      }
    }
    racine.addEventListener("touchstart", (ev) => {
      t = null;
      if (ev.touches.length !== 1 || defilableX(ev.target)) return;
      const p = ev.touches[0];
      t = { xs: p.clientX, x0: p.clientX, y0: p.clientY, lock: false, dx: 0, tot: 0, base: 0, histo: [[ev.timeStamp, p.clientX]] };
      if (etat === "repos" && !reduit()) repos(true);   // en plein mouvement, rien ne bouge avant que le geste soit lu
    }, { passive: true });
    racine.addEventListener("touchmove", (ev) => {
      if (!t || ev.touches.length !== 1) return;
      const p = ev.touches[0];
      if (!t.lock) {
        const dx = p.clientX - t.x0, dy = p.clientY - t.y0;
        if (Math.abs(dx) < VERROU && Math.abs(dy) < VERROU) return;
        if (Math.abs(dx) <= RAPPORT * Math.abs(dy)) { t = null; return; }   // vertical : le navigateur défile, rien ne bouge
        t.lock = true;
        t.x0 = p.clientX;                                                    // le suivi part de zéro, sans saut du seuil
        if (reduit()) return;
        if (etat === "anim") { const r = enchainer(); t.base = r.off; debut(null, r.garde); }   // le doigt attrape la piste en route
        else debut(null);
        mettreEtat("suivi");
      }
      if (reduit()) { t.dx = p.clientX - t.xs; return; }
      const h = t.histo;
      h.push([ev.timeStamp, p.clientX]);
      while (h.length > 2 && ev.timeStamp - h[0][0] > 100) h.shift();
      t.dx = p.clientX - t.x0;
      t.tot = t.base + p.clientX - t.xs;
      const pos = t.base + t.dx;
      decaler(pos > 0 ? (ctx.aG ? Math.min(pos, ctx.L) : caoutchouc(pos)) : (ctx.aD ? Math.max(pos, -ctx.L) : caoutchouc(pos)));
    }, { passive: true });
    racine.addEventListener("touchend", (ev) => {
      const g = t;
      t = null;
      if (!g || !g.lock) return;
      if (reduit()) {
        if (Math.abs(g.dx) >= SEUIL_X) vers(decalage + (g.dx > 0 ? 1 : -1));
        return;
      }
      if (etat === "suivi") lacher(g.tot, vitesse(g, ev.timeStamp));
    }, { passive: true });
    racine.addEventListener("touchcancel", () => {
      const g = t;
      t = null;
      if (g && g.lock && etat === "suivi" && ctx) { ctx.cible = decalage; animer(ctx.off, 0, 0); }
    }, { passive: true });

    majDate(MIN, false);
    repos(false);
    racine.dataset.jour = avant(J.auj, MIN);
    planifier();
    return racine;
  }

  window.JOURS = { monter };
})();
