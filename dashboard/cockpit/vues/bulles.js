/* Projets : le travail de VJ par gros projet, du mois à l'heure.
   Timeline : une ligne par gros projet, une case par jour, par heure ou par 10 min, intensité = tokens.
   Données : GET /api/bulles, [{gros, sous, tokens, h:[[ts,tok]] (1 h), d:[[ts,tok]] (10 min, 48 h)}]. */
(function () {
  const COUL_GROS = {}, COUL_GRIS = "var(--tres-pale)";
  const PAL_AUTRES = ["var(--corail)", "var(--azur)", "var(--vert)", "var(--cyan)", "var(--c-panne)", "var(--mauve)"];
  const coulAutre = (nom) => { if (/^Plomberie|^Infra/.test(nom)) return COUL_GRIS; let h = 0; for (const c of nom) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PAL_AUTRES[h % PAL_AUTRES.length]; };
  "use strict";
  window.VUES = window.VUES || {};
  const PLOMB = "Maintenance (hidden)";   // clé de données posée par bulles-claude (groupes.py) : intacte ; seul l'affichage dit « Infra »
  const aff = (t) => (t === PLOMB ? "Infrastructure (hidden)" : t);
  const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace(".", ",") + " M" : n >= 1e3 ? Math.round(n / 1e3) + " k" : String(n));
  const jour = (ts) => new Date(ts * 1000).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const horloge = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
  const heure = (ts) => horloge.format(ts * 1000);
  const NOMS = 152;   // largeur de la colonne des noms
  let minuteur = null;
  /* Dernière frise connue en copie locale, et relevé lancé dès le chargement du script (avant le rendu des autres blocs) */
  const CLE_COPIE = "cockpit-bulles-v1";
  const valide = (d) => d && d.genere && Array.isArray(d.projets) && (d.projets.length || d.sources);
  const copieLue = () => { try { const d = JSON.parse(localStorage.getItem(CLE_COPIE)); return valide(d) ? d : null; } catch (e) { return null; } };
  const copieEcrire = (d) => { try { localStorage.setItem(CLE_COPIE, JSON.stringify(d)); } catch (e) { /* stockage plein ou refusé */ } };
  /* Dernier relevé gardé en mémoire (module) : le retour Roue vers Projets le réaffiche sans relire ni analyser la copie locale,
     et un relevé encore en vol à l'instant du changement de vue n'est plus jeté : il finit en mémoire et en copie. */
  let MEM = null, EN_VOL = null;
  function chercher() {
    if (EN_VOL) return EN_VOL;
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const stop = ctl ? setTimeout(() => ctl.abort(new DOMException("", "TimeoutError")), 12000) : null;
    EN_VOL = fetch("/api/bulles", { credentials: "same-origin", cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then((d) => { if (!valide(d)) throw new Error("empty report"); MEM = d; copieEcrire(d); return d; })
      .finally(() => { if (stop) clearTimeout(stop); EN_VOL = null; });
    return EN_VOL;
  }
  let PRE = null;   // seulement si la page s'ouvre sur la Map : ailleurs ce relevé ne servirait à rien et prendrait de la bande à /api/stack
  if (/^#carte/.test(location.hash)) { PRE = { t: Date.now(), p: chercher() }; PRE.p.catch(() => {}); }

  const HARNAIS = ["codex", "opencode", "gemini", "pi"];
  function projection(d, source, dateFin) {
    if (!d) return d;
    let releve = d.genere, parties = [d];
    if (source?.includes(":")) {
      const [machine, agent] = source.split(":");
      const hote = d.machines?.[machine];
      releve = hote?.genere || 0;
      parties = [hote?.sources?.[agent]].filter(Boolean);
    } else if (source === "local" && d.sources) {
      parties = [d, ...HARNAIS.map((k) => d.sources[k]).filter(Boolean)];
    } else if (source && source !== "claude" && d.sources) {
      parties = [d.sources[source]].filter(Boolean);
    }
    const fin = dateFin ? Math.min(d.genere, new Date(dateFin + "T23:59:59").getTime() / 1000) : d.genere;
    return { genere: d.genere, fin, releve, projets: parties.flatMap((p) => p.projets), dossiers: parties.flatMap((p) => p.dossiers) };
  }

  window.VUES.bulles = {
    titre: "Projects",
    /* Pour Temps : le dernier relevé connu, et une lecture que la frise montée juste après réutilise. */
    connu: () => MEM ||= copieLue(),
    projection,
    lire() { const p = chercher(); PRE = { t: Date.now(), p }; return p; },
    monter(c, donnees, outils, opt) {
      opt = opt || {};
      const E = { zoom: "tout", pxh: opt.heures && c.clientWidth > 200 ? Math.max(0.3, (c.clientWidth - NOMS - 6) / opt.heures) : opt.pxh || 0.54, ancre: null, deb0: 0, plomb: !!opt.sansModes, ouverts: new Set() };
      let DATA = null, brut = null, source = opt.source, dateFin = opt.dateFin;
      const poser = (d) => { brut = d; DATA = projection(d, source, dateFin); };
      const barre = document.createElement("div"); barre.className = "bl-tete";
      const maj = document.createElement("div"); maj.className = "rb-note";
      const info = document.createElement("div"); info.className = "bl-info rb-note";
      const zone = document.createElement("div");
      /* Frise : un seul conteneur, zoom continu (pincer ou Ctrl + molette), la maille s'adapte seule : jour, heure, 10 min. */
      const defil = document.createElement("div"); defil.className = "bl-defil"; let pinch = null, raf = 0;
      const ecart = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
      const zoomerA = (pxh, cx) => { const tc = E.deb0 + (defil.scrollLeft + cx - NOMS) / E.pxh * 3600; E.pxh = Math.max(0.3, Math.min(30, pxh)); E.ancre = { tc, cx };
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; rendre(); }); };
      defil.style.touchAction = "pan-x pan-y";
      /* touchmove et touchend sur document : la frise est reconstruite à chaque pas, le doigt pose sur une case disparue ne remonterait plus jusqu'à defil */
      const bouge = (e) => { if (pinch && e.touches.length === 2) zoomerA(pinch.p0 * ecart(e.touches) / pinch.d0, pinch.cx); };
      const lache = (e) => { if (e.touches.length < 2) { pinch = null; document.removeEventListener("touchmove", bouge); document.removeEventListener("touchend", lache); document.removeEventListener("touchcancel", lache); } };
      /* Le doigt reste lié à la case touchée au départ. La frise est reconstruite à chaque pas : cette case sort du DOM et ses événements n'arrivent plus ni à defil ni à document. On écoute donc la case elle-même. */
      defil.addEventListener("touchstart", (e) => {
        if (e.touches.length !== 2) return;
        const cible = e.target;
        pinch = { d0: ecart(e.touches), p0: E.pxh, cx: (e.touches[0].clientX + e.touches[1].clientX) / 2 - defil.getBoundingClientRect().left };
        const bouge = (ev) => { if (pinch && ev.touches.length === 2) zoomerA(pinch.p0 * ecart(ev.touches) / pinch.d0, pinch.cx); };
        const lache = (ev) => { if (ev.touches.length < 2) { pinch = null; for (const [n, f] of [["touchmove", bouge], ["touchend", lache], ["touchcancel", lache]]) cible.removeEventListener(n, f); } };
        cible.addEventListener("touchmove", bouge, { passive: true }); cible.addEventListener("touchend", lache, { passive: true }); cible.addEventListener("touchcancel", lache, { passive: true });
      }, { passive: true });
      /* Souris (bureau) : la molette zoome sous le curseur, Maj + molette ou le glisser déplacent. Tactile : pincer, Ctrl + molette (2026-11-03). */
      const souris = () => matchMedia("(min-width: 1100px)").matches;
      defil.addEventListener("wheel", (e) => {
        if (e.shiftKey || (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey)) { e.preventDefault(); defil.scrollLeft += e.deltaX || e.deltaY; return; }
        if (!e.ctrlKey && !souris()) return;
        e.preventDefault(); zoomerA(E.pxh * Math.exp(-e.deltaY * 0.0015), e.clientX - defil.getBoundingClientRect().left);
      }, { passive: false });
      let prise = null;
      defil.addEventListener("mousedown", (e) => { if (e.button !== 0 || !souris() || e.target.closest(".bl-nom,.bl-case")) return; prise = { x: e.clientX, sl: defil.scrollLeft }; defil.style.cursor = "grabbing"; });
      const sourisFin = new AbortController();
      window.addEventListener("mousemove", (e) => { if (prise) defil.scrollLeft = prise.sl - (e.clientX - prise.x); }, { signal: sourisFin.signal });
      window.addEventListener("mouseup", () => { if (prise) { prise = null; defil.style.cursor = ""; } }, { signal: sourisFin.signal });
      defil.addEventListener("scroll", () => bords()); c.append(barre, maj, zone, info); info.textContent = "Tap a cell for details.";
      /* une date à moitié cachée par un bord ne se lit pas : elle attend d'être entière */
      let pistes = [], debutVisible = Infinity, finVisible = -Infinity;
      function bords() {
        const g = defil.scrollLeft, largeur = defil.clientWidth - NOMS, d = g + largeur;
        // Garder une largeur d'avance de chaque côté, sans créer des milliers de cases hors écran.
        if (g < debutVisible || d > finVisible) {
          const marge = Math.max(400, largeur);
          debutVisible = g - marge / 2; finVisible = d + marge / 2;
          for (const remplir of pistes) remplir(g - marge, d + marge);
        }
        const dates = [...defil.querySelectorAll(".bl-axe span")].map(s => [s, s.offsetLeft < g || s.offsetLeft + s.offsetWidth > d]);
        for (const [s, cacher] of dates) s.style.visibility = cacher ? "hidden" : "";
      }

      const zoomBouton = (nom, d, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "ui-btn calme"; b.setAttribute("aria-label", nom); b.title = nom; b.append(outils.icone(d)); b.disabled = true; b.onclick = fn; return b; };
      const mil = () => (defil.clientWidth + NOMS) / 2;
      barre.append(Object.assign(document.createElement("b"), { textContent: "Timeline" }),
        zoomBouton("Zoom out on timeline", window.QG_ICONES.moins, () => zoomerA(E.pxh / 1.6, mil())), zoomBouton("Zoom in on timeline", window.QG_ICONES.plus, () => zoomerA(E.pxh * 1.6, mil())),
        zoomBouton("View full timeline", window.QG_ICONES.cadrer, () => this.api.fenetre((DATA.fin - E.deb0) / 3600)));

      function minuitLocal(ts) { const o = -new Date(ts * 1000).getTimezoneOffset() * 60; return Math.floor((ts + o) / 86400) * 86400 - o; }

      function timeline() {
        for (const b of barre.querySelectorAll("button")) b.disabled = false;
        const fin = DATA.fin, pxh = E.pxh;
        const niveau = pxh < 1.5 ? "tout" : pxh < 12 ? "semaine" : "jour";
        const pas = { tout: 86400, semaine: 3600, jour: 600 }[niveau], seuil48 = DATA.genere - 48 * 3600;
        const debut = DATA.projets.reduce((t, p) => Math.min(t, p.h[0]?.[0] ?? t), fin);
        const deb0 = minuitLocal(debut); E.deb0 = deb0;
        const larg = pas / 3600 * pxh, nb = Math.floor((fin - deb0) / pas) + 1;
        const lots = niveau === "jour" ? [["d", (ts) => ts >= seuil48], ["h", (ts) => ts < seuil48]] : [["h", () => true]];
        const secDe = (k) => (niveau === "jour" && +k < seuil48 ? 3600 : pas);
        // regroupement au pas
        const G = {};
        DATA.projets.forEach((p) => {
          if (p.gros === PLOMB && !E.plomb) return;
          const c = opt.classer ? opt.classer(p) : undefined;   // undefined : groupes.py ; null : masqué ; sinon catégorie de l'arbre
          if (c === null) return;
          const gk = c ? c.gros : p.gros, sk = c ? c.sous : p.sous;
          lots.forEach(([source, ok]) => p[source].forEach(([ts, tok]) => {
            if (!ok(ts) || ts + pas < deb0 || ts > fin) return;
            const k = niveau === "tout" ? minuitLocal(ts) : ts;
            const g = G[gk] || (G[gk] = { tokens: 0, pas: {}, sous: {}, coul: c && c.coul });
            const s = g.sous[sk] || (g.sous[sk] = { tokens: 0, pas: {} });
            g.tokens += tok; s.tokens += tok;
            g.pas[k] = (g.pas[k] || 0) + tok; s.pas[k] = (s.pas[k] || 0) + tok;
          }));
        });
        const poids = opt.poids || (() => 0);   // même ordre que la liste d'à côté
        const noms = Object.keys(G).sort((a, b) => poids(b) - poids(a) || G[b].tokens - G[a].tokens);
        let selection;
        pistes = []; debutVisible = Infinity;
        const grille = document.createElement("div"); grille.className = "bl-grille"; grille.style.width = NOMS + nb * larg + "px";
        const axe = document.createElement("div"); axe.className = "bl-axe";
        const bloc = document.createElement("div"); bloc.className = "bl-coin"; axe.append(bloc);
        const lim = document.createElement("div"); lim.className = "bl-piste"; lim.style.width = nb * larg + "px"; axe.append(lim);
        const stepS = [600, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 604800].find((v) => v / 3600 * pxh >= 55) || 604800;
        pistes.push((gauche, droite) => {
          const premier = Math.max(0, Math.floor(gauche / pxh * 3600 / stepS));
          const dernier = Math.min(Math.floor((fin - deb0) / stepS), Math.ceil(droite / pxh * 3600 / stepS));
          const etiquettes = [];
          for (let i = premier; i <= dernier; i++) {
            const t = deb0 + i * stepS, s = document.createElement("span");
            s.style.left = (t - deb0) / 3600 * pxh + "px";
            s.textContent = stepS >= 86400 || heure(t) === "00:00" ? new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : heure(t);
            etiquettes.push(s);
          }
          lim.replaceChildren(...etiquettes);
        });
        grille.append(axe);
        const ligne = (nom, d, sous, couleur) => {
          const parent = gros, l = document.createElement("div"); l.className = "bl-ligne" + (sous ? " bl-sous" : "");
          const n = document.createElement(sous ? "div" : "button"); n.className = "bl-nom"; n.dataset.k = (sous ? gros + "/" : "") + nom;
          n.append(Object.assign(document.createElement("span"), { textContent: aff(nom) }));
          if (!sous) { n.type = "button"; n.setAttribute("aria-expanded", E.ouverts.has(nom)); }
          if (!sous) { n.onclick = () => { E.ouverts.has(nom) ? E.ouverts.delete(nom) : E.ouverts.add(nom); E.ancre = { tc: deb0 + defil.scrollLeft / pxh * 3600, cx: NOMS }; rendre(); }; }
          const pis = document.createElement("div"); pis.className = "bl-piste"; pis.style.width = nb * larg + "px";
          const max = Math.max(1, ...Object.values(d.pas)), cases = [];
          Object.entries(d.pas).forEach(([k, tok]) => {
            const gauche = (k - deb0) / 3600 * pxh, largeur = Math.max(secDe(k) / 3600 * pxh, 3);
            cases.push({ gauche, largeur, m: gauche + largeur / 2, k, tok, dire: () => {
              const sd = secDe(k), quand = sd >= 86400 ? jour(+k) : sd === 3600 ? jour(+k) + " " + heure(+k) : jour(+k) + " " + heure(+k) + " at " + heure(+k + 600);
              const det = Object.entries(G[parent].sous).filter(([sn, sv]) => sv.pas[k] && (!sous || sn === nom)).sort((a, b) => b[1].pas[k] - a[1].pas[k])
                .map(([sn, sv]) => sn + " " + fmt(sv.pas[k])).join(" · ");
              info.textContent = nom + " · " + quand + " : " + fmt(tok) + " tokens. " + det;
            } });

          });
          /* Une case fait parfois 3 px : on touche la ligne, la case la plus proche répond. Au clavier, les flèches passent de l'une à l'autre. */
          cases.sort((a, b) => a.m - b.m);
          let ici = -1;
          pistes.push((debut, fin) => {
            cases.forEach(q => {
              if (q.gauche + q.largeur < debut || q.gauche > fin) {
                q.x?.remove(); q.x = null; return;
              }
              if (q.x) return;
              const { k, tok } = q, x = q.x = document.createElement("div");
              x.className = "bl-case" + (d.pas[+k - secDe(k)] ? " bl-prec" : "") + (d.pas[+k + secDe(k)] ? " bl-suit" : "") + (selection === q ? " bl-ici" : "");
              x.style.left = q.gauche + "px"; x.style.width = q.largeur + "px";
              x.style.color = "color-mix(in srgb, " + couleur + " " + Math.round(65 + 35 * Math.sqrt(tok / max)) + "%, var(--pan))";
              pis.append(x);
            });
          });
          const choisir = (i) => {
            grille.querySelectorAll(".bl-ici").forEach((e) => e.classList.remove("bl-ici"));
            ici = i; selection = cases[i]; cases[i].x?.classList.add("bl-ici"); cases[i].dire();
            pis.setAttribute("aria-valuenow", i + 1); pis.setAttribute("aria-valuetext", info.textContent);
          };
          pis.onclick = (e) => {
            const px = e.clientX - pis.getBoundingClientRect().left, dist = (q) => Math.max(0, Math.abs(q.m - px) - q.largeur / 2);
            const i = cases.reduce((a, q, k) => (dist(q) < dist(cases[a]) ? k : a), 0);
            if (cases.length && dist(cases[i]) <= 22) choisir(i);
          };
          if (cases.length) {
            pis.tabIndex = 0; pis.dataset.k = n.dataset.k + "|cases";
            for (const [a, v] of [["role", "slider"], ["aria-label", aff(nom) + ", timeline"], ["aria-valuemin", 1], ["aria-valuemax", cases.length], ["aria-valuenow", cases.length], ["aria-valuetext", "Use the arrow keys to browse the timeline"]]) pis.setAttribute(a, v);
            pis.onkeydown = (e) => {
              const i = { ArrowLeft: ici < 0 ? cases.length - 1 : Math.max(0, ici - 1), ArrowRight: ici < 0 ? cases.length - 1 : Math.min(cases.length - 1, ici + 1), Home: 0, End: cases.length - 1 }[e.key];
              if (i == null) return;
              e.preventDefault(); choisir(i);
              const g = defil.scrollLeft, large = defil.clientWidth - NOMS; // la case reste entre la colonne des noms et le bord
              if (cases[i].m < g + 22 || cases[i].m > g + large - 22) defil.scrollLeft = cases[i].m - large / 2;
            };
          }
          l.append(n, pis); grille.append(l);
        };
        let gros = null;
        noms.forEach((nom, i) => {
          const coul = G[nom].coul || (opt.sansModes && nom !== PLOMB && window.VUES.fiches && window.VUES.fiches.teinte(nom)) || COUL_GROS[nom] || coulAutre(nom);   /* dans Temps, la couleur du graphique, avec ou sans l’arbre des projets ; ailleurs 3 projets fixes, les autres en couleur, la plomberie en gris */
          gros = nom; ligne(nom, G[nom], false, coul);
          if (E.ouverts.has(nom)) {
            const ordre = opt.sous ? opt.sous(nom) : [], rang = (sn) => { const i = ordre.findIndex(([n]) => n === sn); return i < 0 ? ordre.length : i; };   // même ordre, mêmes nuances que la liste d'à côté
            Object.entries(G[nom].sous).sort((a, b) => rang(a[0]) - rang(b[0]) || b[1].tokens - a[1].tokens).slice(0, 8).forEach(([sn, sv]) => ligne(sn, sv, true, (ordre[rang(sn)] || [0, coul])[1]));
          }
        });
        window.COMMUN.gardeFocus(defil, () => { defil.replaceChildren(grille); if (!defil.isConnected) zone.replaceChildren(defil); });
        if (E.ancre) { defil.scrollLeft = NOMS + (E.ancre.tc - deb0) / 3600 * pxh - E.ancre.cx; E.ancre = null; }
        else defil.scrollLeft = defil.scrollWidth;
        bords();
      }

      function rendre() { if (DATA) timeline(); }
      /* Chargement : la dernière frise connue s'affiche aussitôt, le relevé frais la remplace,
         une erreur ne fige rien (message court + nouvel essai à 3, 6, 12 s, puis la minute habituelle). */
      let vivant = true, essai = 0, relance = null, seq = 0;
      const agePhrase = (ts) => { const m = Math.max(0, Math.round((Date.now() / 1000 - ts) / 60)); return m < 90 ? m + " min" : Math.round(m / 60) + " h"; };
      const dit = (t = "") => {
        if (opt.releve) {
          const ts = DATA?.releve, date = ts && (Date.now() / 1000 - ts < 86400 ? heure(ts) : jour(ts) + " " + heure(ts));
          opt.releve.textContent = [date && "At " + date, t].filter(Boolean).join(" · ");
          opt.releve.title = date ? "Last report at " + date : "";
        } else maj.textContent = t;
      };
      function charge() {
        const moi = ++seq;
        if (relance) { clearTimeout(relance); relance = null; }
        if (!DATA) { const copie = MEM ||= copieLue(); if (copie) { poser(copie); rendre(); dit(); } }
        const premier = PRE && Date.now() - PRE.t < 30000 ? PRE.p : null; PRE = null;
        (premier || chercher()).then((d) => {
          if (!vivant || moi !== seq) return;
          essai = 0; barre.title = "Tokens = uncached input + output + cache writes";
          const change = !DATA || DATA.genere !== d.genere;   // même relevé que celui déjà affiché : aucun nouveau rendu, la frise ne bouge pas
          if (change && opt.surSources) source = opt.surSources(d);
          poser(d);
          if (change && opt.surReleve) opt.surReleve(DATA);
          dit(Date.now() / 1000 - d.genere > 900 ? "delayed by " + agePhrase(d.genere) : "");
          if (change) rendre();
        }).catch(() => {
          if (!vivant || moi !== seq) return;
          const delai = [3000, 6000, 12000][essai++];
          dit(DATA ? "Report data from " + agePhrase(DATA.genere) + ", retrying" : "Data unavailable, retrying");
          if (delai) relance = setTimeout(charge, delai);
        });
      }
      this.arret = () => { vivant = false; sourisFin.abort(); cancelAnimationFrame(raf); seq++; if (relance) clearTimeout(relance); relance = null; };
      this.api = { zoomPx(px) { E.pxh = px; E.ancre = null; rendre(); }, fenetre(h) { const l = defil.clientWidth || c.clientWidth; if (l > 200) { E.pxh = Math.max(0.3, (l - NOMS - 6) / h); E.ancre = null; rendre(); } }, rafraichir: rendre,
        source(id, date) { source = id; dateFin = date; poser(brut); E.ancre = null; if (opt.surReleve) opt.surReleve(DATA, true); rendre(); dit(); } };
      const reprendre = () => { if (document.visibilityState === "visible") charge(); };
      document.addEventListener("visibilitychange", reprendre, { signal: sourisFin.signal });
      window.addEventListener("pageshow", (e) => { if (e.persisted) reprendre(); }, { signal: sourisFin.signal });
      charge(); minuteur = setInterval(reprendre, 60000);
    },
    demonter() {
      this.api = null; this.arret && this.arret(); this.arret = null;
      if (minuteur) clearInterval(minuteur); minuteur = null;
    },
  };
})();
