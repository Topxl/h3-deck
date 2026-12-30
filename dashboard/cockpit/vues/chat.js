/* Le chat du QG. À gauche les conversations par projet, à droite le fil suivi en direct.
   Serveur : chat_qg.py (actions chat_*). Le tour vit là-bas : fermer ou recharger la page ne perd rien.
   Un message écrit reste dans la file locale jusqu'à ce que le serveur l'ait reçu ; son `client` empêche le double envoi. */
(function () {
  "use strict";
  const { el } = window.COMMUN, BR = window.BRIQUES, TEXTE = window.CHAT_TEXTE;
  const RELAIS = document.body.dataset.relais ?? (document.body.dataset.api ?? "/api");
  // L'espace partagé range ses copies à part : ni celles du Chat de VJ, ni celles d'un autre invité.
  const ESPACE = document.body.dataset.espace || "", CHAT = ESPACE + "chat";
  const BUREAU = matchMedia("(min-width:1100px)"), DOIGT = matchMedia("(pointer:coarse)");
  const EN_VOL = ["lance", "en_cours", "arret"], DITS = { quota: "Resume scheduled", attend: "Queued", echec: "Failed", travaille: "In progress", doute: "No recent activity", fini: "Done" }, PAR_PROJET = 5, LONG_MAX = 30000;
  const PHOTO_BLOC = 1024 * 1024;
  const PHOTO_TYPES = {jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
    avif: "image/avif", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff", heic: "image/heic", heif: "image/heif"};
  const PHOTO_MIMES = new Set(Object.values(PHOTO_TYPES));
  // Cache borné à cet onglet. Les requêtes en cours restent en mémoire seulement.
  const reserves = new Map();
  try {
    for (const [cle, lot] of JSON.parse(sessionStorage.getItem(CHAT + ".pistes") || "[]")) reserves.set(cle, lot);
  } catch {}
  function garderPistes() {
    try {
      sessionStorage.setItem(CHAT + ".pistes", JSON.stringify([...reserves].map(([cle, { reserve, vues }]) => [cle, { reserve, vues }])));
    } catch {}
  }
  const SOURCES = { t3: "T3", kb: "Kanban", cl: "Claude Code", cx: "Codex", he: "Hermes", fo: "Background agent", co: "Older conversation" };
  const MOTEURS = [["hermes", "Hermes", "Hermes"]], EFFORTS = [["low", "Low"], ["medium", "Medium"], ["high", "High"], ["xhigh", "Extra High"], ["max", "Max"]];
  const VOIES = { hermes: "Hermes", direct: "Direct", leger: "Claude Code Lite" };
  const voieSure = (v) => VOIES[v] ? v : "hermes";
  const nomVoie = (voie, moteur) => voie === "direct" && moteur === "external" ? "Claude Code" : VOIES[voie];
  const DEFAUT = { modele: "Hermès", effort: "medium", voie: "hermes" }, FAVORIS = [];
  const DESSIN = window.QG_ICONES;
  const JOLIS = JSON.parse(document.getElementById("noms-projets").textContent);
  const GENRES = { commande: ["command", "commands"], lecture: ["read", "reads"], fichier: ["change", "changes"], recherche: ["search", "searches"], web: ["web page", "web pages"], autre: ["tool", "tools"] };

  /* ---- petits outils ---- */
  function icone(nom, classe = "") {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS(s.namespaceURI, "path");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.setAttribute("class", ("ui-icone " + classe).trim());
    p.setAttribute("d", Object.hasOwn(DESSIN, nom) ? DESSIN[nom] : DESSIN.autre); s.append(p);
    return s;
  }
  /* Le logo du projet, sinon son initiale. */
  function logoProjet(id, nom, brand) {
    if (brand) {
      const mark = el("span", "ch-logo");
      mark.dataset.qgBrand = brand;
      mark.setAttribute("aria-hidden", "true");
      return mark;
    }
    const image = window.LOGOS?.[id], s = el(image ? "img" : "span", "ch-logo");
    if (image) { s.src = "data:image/webp;base64," + image; s.alt = ""; } else s.dataset.initiale = nom[0].toUpperCase();
    return s;
  }
  function bouton(act, nom, { ico, classe = "", texte, ...infos } = {}) {
    const b = el("button", "ui-btn " + classe);
    b.type = "button"; b.dataset.act = act; Object.assign(b.dataset, infos);
    if (ico) b.append(icone(ico));
    if (texte) b.append(el("span", "", texte)); else { b.setAttribute("aria-label", nom); b.title = nom; b.classList.add("icone"); }
    return b;
  }
  const lire = (cle, vide) => { try { return JSON.parse(localStorage.getItem(cle)) ?? vide; } catch (e) { return vide; } };
  const garder = (cle, v) => { try { localStorage.setItem(cle, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const pause = (ms, signal) => new Promise((ok) => { const m = setTimeout(ok, ms); signal?.addEventListener("abort", () => { clearTimeout(m); ok(); }, { once: true }); });
  const compter = (n, [un, des]) => n + " " + (n > 1 ? des : un);
  const heure = (t) => new Date(t * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const duree = (s) => s < 60 ? Math.max(1, Math.round(s)) + " s" : s < 3600 ? Math.floor(s / 60) + " min" + (s < 600 && Math.round(s % 60) ? " " + Math.floor(s % 60) + " s" : "") : window.COMMUN.tempsAgent(s);
  function jour(t) {
    const d = new Date(t * 1000), n = new Date(), ecart = Math.round((new Date(n).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
    return ecart === 0 ? "Today" : ecart === 1 ? "Yesterday" : d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() === n.getFullYear() ? {} : { year: "numeric" }) });
  }
  const quand = (t) => { const s = Date.now() / 1000 - t; return s < 60 ? "" : s < 3600 ? Math.floor(s / 60) + " min" : s < 86400 ? Math.floor(s / 3600) + " h" : s < 30 * 86400 ? Math.floor(s / 86400) + " d" : Math.floor(s / 2592000) + " mo"; };

  async function post(action, infos = {}, { signal, chemin = "/parler", delai = 35000, garderEnVol = false } = {}) {
    const c = new AbortController(), arret = () => c.abort(), m = setTimeout(() => c.abort(new DOMException("", "TimeoutError")), delai);
    if (signal?.aborted) arret();
    signal?.addEventListener("abort", arret, { once: true });
    try {
      const body = JSON.stringify({ action, ...infos });
      const r = await fetch(RELAIS + chemin, { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body, keepalive: garderEnVol && new Blob([body]).size < 64000, signal: c.signal });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d) throw Object.assign(new Error(d?.erreur || "H3 Deck is not responding."), { code: r.ok ? 502 : r.status });
      return d;
    } finally { clearTimeout(m); signal?.removeEventListener("abort", arret); }
  }

  /* ---- redessiner sans clignoter : on ne touche que ce qui a changé ---- */
  function greffe(vieux, neuf) {
    if (vieux.nodeName !== neuf.nodeName || vieux.dataset.glisser !== neuf.dataset.glisser) { vieux.replaceWith(neuf); return neuf; }
    if (vieux.dataset.garde && vieux.dataset.garde === neuf.dataset.garde) return vieux;
    if (vieux.dataset.garde || neuf.dataset.garde) { vieux.replaceWith(neuf); return neuf; }
    const memeImage = vieux.nodeName === "IMG" && vieux.dataset.nom === neuf.dataset.nom;
    if (!memeImage) for (const { name } of [...vieux.attributes]) if (!neuf.hasAttribute(name)) vieux.removeAttribute(name);
    if (!memeImage) for (const { name, value } of [...neuf.attributes]) if (vieux.getAttribute(name) !== value) vieux.setAttribute(name, value);
    const a = [...vieux.childNodes], b = [...neuf.childNodes];
    b.forEach((y, i) => {
      const x = a[i];
      if (!x) vieux.append(y);
      else if (x.nodeType !== y.nodeType) x.replaceWith(y);
      else if (x.nodeType === 3) { if (x.data !== y.data) x.data = y.data; }
      else greffe(x, y);
    });
    a.slice(b.length).forEach((x) => x.remove());
    return vieux;
  }
  /* items : { k identité, s signature, faire() -> élément, maj(élément) pour un contenu suivi à part } */
  function poser(zone, items) {
    const la = zone.la ||= new Map(), ici = new Set(items.map((x) => x.k));
    for (const [k, e] of la) if (!ici.has(k)) { e.remove(); la.delete(k); }
    let place = zone.firstChild;
    for (const { k, s, faire, maj } of items) {
      let e = la.get(k);
      if (!e) { e = faire(); maj?.(e); }
      else if (e.s !== s) { if (maj) maj(e); else { const suivant = e === place; e = greffe(e, faire()); if (suivant) place = e; } }
      e.s = s; e.k = k; la.set(k, e);
      if (e === place) place = place.nextSibling; else zone.insertBefore(e, place);
    }
  }

  /* ---- ce qui survit au changement de page ---- */
  const COPIE = CHAT + ".liste", FILE = CHAT + ".file", BROUILLONS = CHAT + ".brouillons", DERNIER = CHAT + ".dernier", CHOIX = CHAT + ".choix", JOINTS = CHAT + ".joints", REPLIS = CHAT + ".replis", ETOILES = CHAT + ".favoris";
  const LECTURE = CHAT + ".lecture";
  const CALCUL_ASTRO = Symbol();
  const DEMANDE_ASTRO = "I want to do an astrology calculation. Ask me for the birth date, time, and place and which calculation I want.";
  const TRANSFERTS = CHAT + ".transferts";
  const FILE_SECOURS = CHAT + ".file-secours";
  const transferts = new Map(lire(TRANSFERTS, []));
  let lecture = lire(LECTURE, null), lectureModifiee = false;
  const connus = new Map(), images = new Map(), ouverts = new Set(), lieux = new Map();   // lieux : où VJ lisait dans chaque fil
  let file = lire(FILE, []), envoi = false, reveil = () => {}, V = null;   // V : la vue montée
  /* Android peut tuer l'appli avant que localStorage n'atteigne le disque (jusqu'à une minute) ; IndexedDB écrit aussitôt : il tient la copie sûre, relue au démarrage. */
  const depart = file, base = new Promise((ok) => { try { const r = indexedDB.open(CHAT, 1); r.onupgradeneeded = () => r.result.createObjectStore("copies"); r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null); } catch (e) { ok(null); } });
  const copies = (mode, faire) => base.then((b) => b && new Promise((ok) => { const t = b.transaction("copies", mode), q = faire(t.objectStore("copies")); t.oncomplete = () => ok(q.result); t.onabort = () => ok(null); })).catch(() => null);
  const copier = (cle, v) => copies("readwrite", (c) => c.put(v, cle));
  function garderLecture(suite) {
    if (suite?.fil === lecture?.fil && suite?.k === lecture?.k && suite?.d === lecture?.d
        && JSON.stringify(suite?.plis) === JSON.stringify(lecture?.plis)) return;
    lecture = suite;
    lectureModifiee = true;
    garder(LECTURE, lecture);
    copier(LECTURE, lecture);
  }
  const memoriserChoix = (v) => { const c = { ...lire(CHOIX, {}), ...v }; garder(CHOIX, c); copier(CHOIX, c); };
  const joints = new Map();   // brouillon -> {cite, images} : trop lourd pour localStorage
  const imagesUniques = (images) => {
    const vues = new Set();
    return images.filter(({ data, empreinte }) => {
      const cle = empreinte || data;
      if (vues.has(cle)) return false;
      vues.add(cle);
      return true;
    });
  };
  // localStorage répond immédiatement, IndexedDB peut revenir après les premières frappes.
  // Dater chaque fil, même vidé, pour ne pas remettre un message déjà envoyé.
  let textes = lire(BROUILLONS, {});
  function fusionner(cible, source) {
    if (!source) return cible;
    const dates = cible.dates ||= {};
    for (const cle of new Set([...Object.keys(source), ...Object.keys(source.dates || {})])) {
      if (cle === "dates") continue;
      const date = source.dates?.[cle] || 0;
      if (date <= (dates[cle] ?? (cle in cible ? 0 : -1))) continue;
      dates[cle] = date;
      if (source[cle]) cible[cle] = source[cle]; else delete cible[cle];
    }
    return cible;
  }
  const sauvegardes = new Map(), echecs = new Set();
  function surveiller(cle, operation) {
    sauvegardes.set(cle, operation);
    operation.then(ok => {
      if (sauvegardes.get(cle) !== operation) return;
      sauvegardes.delete(cle);
      if (ok) echecs.delete(cle); else echecs.add(cle);
    });
  }
  // Relire dans la transaction pour ne pas écraser les autres fils d’un autre onglet.
  function modifier(cle, changer) {
    return copies("readwrite", c => {
      const r = c.get(cle);
      r.onsuccess = () => c.put(changer(r.result), cle);
      return r;
    });
  }
  function brouillon(cle, texte, distant = false) {
    if (texte === undefined) return textes[cle] || "";
    fusionner(textes, lire(BROUILLONS, {}));
    if (texte.trim()) textes[cle] = texte; else delete textes[cle];
    const dates = textes.dates ||= {};
    dates[cle] = Math.max(Date.now(), (dates[cle] || 0) + 1);
    if (partage && !distant) {
      if (!revisions[cle]) {
        revisions[cle] = {rev:0, date:-1};
        garder(REVISIONS, revisions);
      }
      attentes.add(cle);
      if (!textes[cle] && conflits.has(cle)) queueMicrotask(() => {
        if (!aBrouillon(cle) && conflits.has(cle)) {
          const autre = conflits.get(cle);
          appliquerVersion(cle, autre);
          noter(cle, autre.rev, dateLocale(cle));
          V?.actualiserTexte(cle);
        }
      });
      programmer(texte ? 450 : 0);
    }
    const local = garder(BROUILLONS, textes);
    const copie = { ...textes, dates: { ...dates } };
    surveiller(BROUILLONS, modifier(BROUILLONS, d => fusionner(d || {}, copie)).then(v => v !== null || local));
  }
  window.addEventListener("storage", e => {
    if (e.key === BROUILLONS) {
      const avant = {...textes.dates};
      fusionner(textes, lire(BROUILLONS, {}));
      for (const [cle, date] of Object.entries(textes.dates || {})) {
        if (date !== avant[cle]) V?.actualiserTexte(cle);
      }
    }
    if (partage && e.key === REVISIONS) {
      for (const [cle, etat] of Object.entries(lire(REVISIONS, {}))) {
        if (etat.rev > (revisions[cle]?.rev || 0)) {
          revisions[cle] = etat;
          if (!modifie(cle)) {
            conflits.delete(cle);
            attentes.delete(cle);
            V?.actualiserTexte(cle);
          }
        }
      }
    }
  });
  const jointsTouches = new Set();
  function joindre(cle, cite, imgs, distant = false) {
    const avant = joints.get(cle);
    if (!avant?.importation && (avant?.cite || "") === cite && identiques(avant?.images || [], imgs)) return;
    const valeur = cite || imgs.length ? { cite, images: [...imgs] } : null;
    if (valeur) joints.set(cle, valeur); else if (!joints.delete(cle)) return;
    jointsTouches.add(cle);
    if (partage && !distant) brouillon(cle, brouillon(cle));
    try { ongletsJoints?.postMessage({cle, valeur}); } catch { /* IndexedDB reste disponible */ }
    surveiller(JOINTS + cle, modifier(JOINTS, (j = new Map()) => {
      if (valeur) j.set(cle, valeur); else j.delete(cle);
      return j;
    }).then(v => v !== null));
  }
  const lectureBrouillons = Promise.all([BROUILLONS, JOINTS].map(k => copies("readonly", c => c.get(k)))).then(([d, j]) => {
    fusionner(textes, lire(BROUILLONS, {}));
    if (d) garder(BROUILLONS, fusionner(textes, d));
    j?.forEach((v, k) => { if (!jointsTouches.has(k) && !joints.has(k)) joints.set(k, v); });
    V?.reprendreBrouillon();
  });
  // Une révision confirmée par fil. Une édition hors ligne garde sa base, même après fermeture.
  const partage = !ESPACE && (window.QG_HERMES || location.hostname.startsWith("qg.")) && !!RELAIS;
  // Deux onglets du même navigateur reçoivent déjà les frappes par localStorage.
  // Un Blob partagé entre onglets n'a pas à refaire le trajet vers le serveur.
  let ongletsJoints;
  if (partage && window.BroadcastChannel) {
    try {
      ongletsJoints = new BroadcastChannel(JOINTS);
      ongletsJoints.onmessage = ({data:{cle, valeur}}) => {
        if (enImport(cle)) return;
        jointsTouches.add(cle);
        if (valeur) joints.set(cle, valeur); else joints.delete(cle);
        V?.actualiserTexte(cle);
      };
    } catch { /* navigation privée */ }
  }
  const REVISIONS = BROUILLONS + ".revisions";
  const conflits = new Map(), attentes = new Set(), manquants = new Set();
  const revisions = lire(REVISIONS, {}), CURSEUR = REVISIONS + ".avecJoints";
  const dernierLu = lire(CURSEUR, 0);
  let depuis = Object.keys(revisions).length && Number.isSafeInteger(dernierLu) ? dernierLu : 0;
  let occupe = false, relance, pret = false;
  const dateLocale = cle => textes.dates?.[cle] || 0;
  const modifie = cle => revisions[cle] ? revisions[cle].date !== dateLocale(cle) : !!brouillon(cle);
  function programmer(ms = 450) {
    if (!partage) return;
    clearTimeout(relance);
    relance = setTimeout(echanger, ms);
  }
  function noter(cle, rev, date, pieces = joints.has(cle)) {
    manquants.delete(cle);
    revisions[cle] = { rev, date, pieces };
    garder(REVISIONS, revisions);
    conflits.delete(cle);
    if (dateLocale(cle) === date) attentes.delete(cle);
    else attentes.add(cle);
  }
  // Les originaux restent privés. Seuls les identifiants de photos complètes
  // entrent dans la révision qui réunit texte, citation et images.
  const deposees = new Set(), receptions = new Map(), progres = new Map();
  function progresJoint(cle, etape) {
    if (etape) progres.set(cle, etape); else progres.delete(cle);
    V?.etatPieces(cle);
  }
  const identiques = (a, b) => a.length === b.length &&
    a.every((im, i) => im === b[i] || (im.empreinte && im.empreinte === b[i].empreinte));
  const identique = (a, b) => a.texte === b.texte && (a.cite || "") === (b.cite || "") &&
    identiques(a.photos || [], b.photos || []);
  const localDuFil = cle => ({texte:brouillon(cle), cite:joints.get(cle)?.cite || "", photos:joints.get(cle)?.images || []});
  const blocPrive = photo => post("chat_brouillons", {photo}, {delai:45000});
  async function deposerPieces(cle, images) {
    const photos = [];
    for (const image of images) {
      if (!image.original && image.data) {
        image.original = new Blob([Uint8Array.from(atob(image.data), c => c.charCodeAt(0))], {type:image.mime});
      }
      const {original, mime} = image;
      const empreinte = image.empreinte ||= await empreintePhoto(original);
      const photo = {empreinte, mime, taille:original.size, nom:image.nom};
      if (!deposees.has(mime + empreinte)) {
        progresJoint(cle, "envoi");
        let {octet} = await blocPrive({...photo, octet:0, data:""});
        while (octet !== original.size) {
          if (joints.get(cle)?.images !== images) return null;
          if (!Number.isSafeInteger(octet) || octet < 0 || octet > original.size) throw Error("Invalid position");
          const data = await encoderBloc(original.slice(octet, octet + PHOTO_BLOC));
          const suite = await blocPrive({...photo, octet, data});
          if (suite.octet <= octet) throw Error("Transfer interrupted");
          octet = suite.octet;
        }
        deposees.add(mime + empreinte);
      }
      photos.push(photo);
    }
    return photos;
  }
  async function recevoirPieces(ligne) {
    const {cle, photos = []} = ligne, images = [];
    let lot = receptions.get(cle);
    if (lot?.rev !== ligne.rev) {
      lot = {rev:ligne.rev, completes:[...(joints.get(cle)?.images || [])]};
      receptions.set(cle, lot);
    }
    for (const photo of photos) {
      const {empreinte, mime, taille} = photo;
      deposees.add(mime + empreinte);
      let image = lot.completes.find(im => im.empreinte === empreinte && im.mime === mime && im.original?.size === taille);
      if (!image) {
        progresJoint(cle, "reception");
        let recu = lot.partiel;
        if (recu?.empreinte !== empreinte) {
          recu = {empreinte, blocs:[], octet:0};
          lot.partiel = recu;
        }
        while (recu.octet < taille) {
          const {data} = await blocPrive({...photo, octet:recu.octet});
          const bloc = Uint8Array.from(atob(data), c => c.charCodeAt(0));
          if (!bloc.length || recu.octet + bloc.length > taille) throw Error("Incomplete photo");
          recu.blocs.push(new Blob([bloc]));
          recu.octet += bloc.length;
        }
        const original = new Blob(recu.blocs, {type:mime});
        lot.partiel = null;
        if (await empreintePhoto(original, empreinte.startsWith("blocs:")) !== empreinte) throw Error("Photo transfer pending");
        image = {mime, empreinte, original, nom:photo.nom};
        lot.completes.push(image);
      }
      images.push(image);
    }
    return images;
  }
  function appliquerVersion(cle, version) {
    joindre(cle, version.cite || "", version.images || [], true);
    brouillon(cle, version.texte, true);
  }
  async function recevoir(ligne, sent) {
    const {cle, rev} = ligne;
    const base = revisions[cle]?.rev || 0;
    const ancienClient = revisions[cle]?.pieces === undefined && (ligne.cite || ligne.photos?.length);
    if (rev < base || (rev === base && !sent && !ancienClient && !manquants.has(cle))) return;
    if (sent && identique(sent, ligne)) {
      noter(cle, rev, sent.date, !!(sent.photos.length || sent.cite));
      return;
    }
    if (identique(localDuFil(cle), ligne)) {
      const conflit = conflits.has(cle);
      noter(cle, rev, dateLocale(cle));
      if (!conflit && !progres.has(cle)) return;
    } else {
      let images;
      try {
        images = await recevoirPieces(ligne);
      } catch (e) {
        progresJoint(cle, "reprise");
        throw e;
      }
      if (rev < (revisions[cle]?.rev || 0)) { progresJoint(cle); return; }
      const version = {...ligne, images};
      if ((modifie(cle) || attentes.has(cle) || enImport(cle)) && (aBrouillon(cle) || enImport(cle))) {
        conflits.set(cle, version);
        attentes.delete(cle);
      } else {
        appliquerVersion(cle, version);
        noter(cle, rev, dateLocale(cle));
      }
    }
    receptions.delete(cle);
    progresJoint(cle);
    V?.actualiserTexte(cle);
  }
  const enImport = cle => [...importsPhotos].some(lot => lot.cle === cle);
  const aTransmettre = k => !manquants.has(k) && !enImport(k) && !conflits.has(k) && /^[a-zA-Z0-9_:-]{1,120}$/.test(k) && brouillon(k).length <= LONG_MAX;
  async function echanger() {
    if (!partage || !pret || occupe || !navigator.onLine) return;
    const cle = [...attentes].find(aTransmettre);
    if (!cle && (!V || document.hidden)) return;
    occupe = true;
    let suite = false;
    try {
      let modif = null;
      if (cle) {
        const images = joints.get(cle)?.images || [];
        const photos = images.length ? await deposerPieces(cle, images) : [];
        if (["envoi","attente","format"].includes(progres.get(cle))) progresJoint(cle);
        if (!photos || !identiques(images, joints.get(cle)?.images || []) || !aTransmettre(cle)) {
          suite = true;
          return;
        }
        modif = {cle, texte:brouillon(cle), cite:joints.get(cle)?.cite || "", photos, base:revisions[cle]?.rev || 0};
      }
      const date = cle && dateLocale(cle);
      const d = await post("chat_brouillons", {depuis, modif}, {delai:10000, garderEnVol:true});
      if (!Array.isArray(d.lignes)) return;
      if (modif && d.actuel) await recevoir(d.actuel, {...modif, date});
      for (const ligne of d.lignes) {
        await recevoir(ligne);
        depuis = Math.max(depuis, ligne.rev);
      }
      if (d.lignes.length && !conflits.size && garder(BROUILLONS, textes) && garder(REVISIONS, revisions)) garder(CURSEUR, depuis);
      suite = d.suite || [...attentes].some(aTransmettre);
    } catch (e) {
      if (e.code === 409) deposees.clear();
      if (cle && attentes.delete(cle)) {
        attentes.add(cle);
        if (joints.has(cle)) progresJoint(cle, e.code === 400 ? "format" : "attente");
        else if (progres.get(cle) === "envoi") progresJoint(cle);
      }
    } finally {
      occupe = false;
      if (suite) programmer(80);
      else if ([...attentes].some(aTransmettre)) programmer(5000);
    }
  }
  if (partage) {
    lectureBrouillons.then(() => {
      for (const cle of new Set([...Object.keys(textes), ...Object.keys(revisions), ...joints.keys()])) {
        if (cle === "dates") continue;
        if (modifie(cle) || (joints.has(cle) && !revisions[cle]?.pieces)) attentes.add(cle);
        else if (revisions[cle]?.pieces && !joints.has(cle)) {
          manquants.add(cle);
          depuis = 0;
          progresJoint(cle, "reprise");
        }
      }
      pret = true;
      echanger();
    });
    addEventListener("online", echanger);
    addEventListener("focus", echanger);
    addEventListener("pagehide", echanger);
    document.addEventListener("visibilitychange", echanger);
    setInterval(() => { if (V && !document.hidden) echanger(); }, 5000);
  }
  const restaure = Promise.race([Promise.all([FILE, CHOIX, LECTURE, TRANSFERTS].map((k) => copies("readonly", (c) => c.get(k))).concat(lectureBrouillons)), pause(2000).then(() => [])]).then(([attente, choix, place, photos]) => {
    if (choix) garder(CHOIX, choix);
    if (attente && !lire(FILE_SECOURS, false)) file = [...attente, ...file.filter((x) => !depart.includes(x))];
    photos?.forEach((noms, client) => transferts.set(client, noms));
    if (!lectureModifiee && place !== undefined) {
      lecture = place;
      V?.reprendreLecture();
    }
    V?.restaurer();
  });
  let versionFile = 0;
  function sauverFile() {
    const version = ++versionFile;
    const reste = file.filter((x) => !x.recu), disque = copier(FILE, reste);
    const locaux = reste.filter((x) => !x.images.some((im) => im.original)); // JSON ne peut pas garder un Blob
    const complet = locaux.length === reste.length;
    const poids = locaux.reduce((n, x) => n + x.images.reduce((p, im) => p + im.data.length, 0), 0);
    // Le secours localStorage est synchrone et bien plus petit qu'IndexedDB.
    const secours = complet && poids < 2e6 && garder(FILE, reste);
    if (!secours) garder(FILE, reste.filter((x) => !x.images.length));
    const resultat = disque.then((cle) => {
      if (version !== versionFile) return cle !== null || secours;
      if (cle !== null) { garder(FILE_SECOURS, false); return true; }
      const sauve = secours || garder(FILE, locaux);
      garder(FILE_SECOURS, sauve);
      return sauve && complet;
    });
    surveiller(FILE, resultat);
    return resultat;
  }
  const aBrouillon = (cle) => !!brouillon(cle) || joints.has(cle);
  function ranger(x) {   // message refusé dont la conversation n'est pas à l'écran : il y redevient un brouillon
    const cle = String(x.fil || x.brouillon || "nouvelle"), j = joints.get(cle);
    brouillon(cle, [x.texte, brouillon(cle)].filter(Boolean).join("\n\n"));
    joindre(cle, j?.cite || "", imagesUniques([...x.images, ...(j?.images || [])]));
  }
  function deplacer(de, vers) {   // la conversation reçoit son numéro : ce qui s'écrivait la suit
    if (de === vers) return;
    const t = [brouillon(vers), brouillon(de)].filter(Boolean).join("\n\n"), j = joints.get(de);
    brouillon(vers, t); brouillon(de, "");
    if (j) { joindre(vers, j.cite, j.images); joindre(de, "", []); }
  }

  /* La file d'envoi : un message après l'autre, dans l'ordre, jusqu'à ce que le serveur dise « reçu ». */
  const sauverTransferts = () => { garder(TRANSFERTS, [...transferts]); copier(TRANSFERTS, transferts); };
  function oublierTransferts(x) {
    if (transferts.delete(x.client)) sauverTransferts();
  }
  function encoderBloc(blob) {
    return new Promise((ok, non) => {
      const r = new FileReader();
      r.onload = () => ok(r.result.split(",", 2)[1]);
      r.onerror = () => non(r.error);
      r.readAsDataURL(blob);
    });
  }
  async function empreintePhoto(original, parBlocs = original.size > PHOTO_BLOC) {
    const sha = (octets) => crypto.subtle.digest("SHA-256", octets);
    const hex = (octets) => Array.from(new Uint8Array(octets), (o) => o.toString(16).padStart(2, "0")).join("");
    if (!parBlocs) return hex(await sha(await original.arrayBuffer()));
    const sommes = new Uint8Array(32 * Math.ceil(original.size / PHOTO_BLOC));
    for (let octet = 0; octet < original.size; octet += PHOTO_BLOC) {
      const bloc = await original.slice(octet, octet + PHOTO_BLOC).arrayBuffer();
      sommes.set(new Uint8Array(await sha(bloc)), 32 * (octet / PHOTO_BLOC));
    }
    return "blocs:" + hex(await sha(sommes));
  }
  async function transfererOriginal(x, image) {
    const { original, mime, empreinte } = image;
    let octet = 0;
    while (file.includes(x)) {
      const data = await encoderBloc(original.slice(octet, octet + PHOTO_BLOC));
      const d = await post("chat_deposer_bloc_photo", { client: x.client, octet, taille: original.size, mime, empreinte, data }, { delai: 70000 });
      if (d.photo && d.octet === original.size) return d.photo;
      if (!Number.isSafeInteger(d.octet) || d.octet < 0 || d.octet >= original.size || d.octet === octet) throw new Error("Transfer interrupted.");
      octet = d.octet;
    }
  }
  async function transfererPhotos(x) {
    const photos = transferts.get(x.client) || [];
    for (let i = photos.length; i < x.images.length && file.includes(x); i++) {
      const image = x.images[i];
      const photo = image.original ? await transfererOriginal(x, image)
        : (await post("chat_deposer_photo", { client: x.client, image }, { delai: 70000 })).photo;
      if (!file.includes(x)) break;
      photos.push({id:photo, name:image.nom});
      transferts.set(x.client, photos);
      sauverTransferts();
      x.panne = false;
      V?.dessiner();
    }
    return photos;
  }

  async function vider() {
    await restaure;
    if (envoi) return;
    envoi = true;
    try {
      for (let x; (x = file.find((y) => !y.recu));) {
        try {
          const photos = await transfererPhotos(x);
          if (!file.includes(x)) continue;
          const d = await post("chat_envoyer", { texte: x.texte, client: x.client, modele: x.modele, effort: x.effort, voie: x.voie, ...(x.fil ? { fil: x.fil } : { projet: x.projet }),
            ...(photos.length ? { photos } : {}), ...(x.proposition ? { proposition: x.proposition } : {}) }, { delai: 70000 });
          if (!file.includes(x)) continue;
          Object.assign(x, { recu: d.fil, t: Date.now(), panne: false });
          oublierTransferts(x);
          for (const y of file) if (!y.recu && !y.fil && y.neuf === x.neuf) y.fil = d.fil;
          sauverFile();
          V?.arrive(x);
        } catch (e) {
          if (!file.includes(x)) continue;
          if (e.code === 410 && x.images.length) oublierTransferts(x);
          if (e.code >= 400 && e.code < 500 && ![401, 403, 408, 410, 429].includes(e.code)) {
            oublierTransferts(x);
            file = file.filter((y) => y !== x); sauverFile();
            V ? V.rendre(x, e.message) : ranger(x);
          } else {
            x.panne = true; V?.dessiner();
            await Promise.race([pause(5000), new Promise((ok) => { reveil = ok; })]);
          }
        }
      }
    } finally { envoi = false; }
  }
  addEventListener("online", () => reveil());

  /* Les images du QG passent par une lecture connectée ; chargées quand elles approchent de l'écran. */
  const photoParBlocs = /^img_[0-9a-f]{32}\./;
  let lecturePhotos = new AbortController();
  let suitePhotos = Promise.resolve();
  function libererPhotos() {
    lecturePhotos.abort();
    lecturePhotos = new AbortController();
    suitePhotos = Promise.resolve();
    for (const [nom, promesse] of images) {
      if (!photoParBlocs.test(nom)) continue;
      images.delete(nom);
      promesse.then((f) => URL.revokeObjectURL(f.url), () => {});
    }
  }
  const regard = new IntersectionObserver((l) => l.forEach(({ target: i, isIntersecting }) => {
    if (!isIntersecting) return;
    regard.unobserve(i);
    mediaDe(i.dataset.nom).then((f) => {
      if (i instanceof HTMLVideoElement && f.apercu) i.poster = "data:image/jpeg;base64," + f.apercu;
      i.src = f.url;
    }, () => (i.closest(".ch-image") || i).classList.add("ch-absente"));
  }), { rootMargin: "600px" });
  function mediaDe(nom) {
    if (!images.has(nom)) {
      const signal = photoParBlocs.test(nom) || /^qg-[a-f0-9]{64}$/.test(nom) ? lecturePhotos.signal : undefined;
      const media = signal ? suitePhotos.then(() => lireMedia(nom, signal)) : lireMedia(nom);
      const lecture = media.catch((e) => { if (images.get(nom) === lecture) images.delete(nom); throw e; });
      if (signal) suitePhotos = lecture.catch(() => {});
      images.set(nom, lecture);
    }
    return images.get(nom);
  }
  async function lireMedia(nom, signal) {
    if (signal) {
      try {
        const blocs = [];
        let octet = 0, d;
        do {
          d = await post("chat_lire_bloc_photo", { photo: nom, octet }, { delai: 60000, signal });
          const data = atob(d.data), bloc = new Uint8Array(data.length);
          for (let i = 0; i < data.length; i++) bloc[i] = data.charCodeAt(i);
          if (!bloc.length) throw new Error("Incomplete photo.");
          blocs.push(new Blob([bloc]));
          octet += bloc.length;
        } while (octet < d.taille);
        return { url: URL.createObjectURL(new Blob(blocs, { type: d.mime })), mime: d.mime };
      } catch (e) { if (e.code !== 404) throw e; }
    }
    const d = await post("media", nom.startsWith("img_") ? { image: nom } : { nom }, { chemin: "/media", delai: 60000, signal });
    const data = d.image || d.audio;
    return { url: URL.createObjectURL(await (await fetch("data:" + d.mime + ";base64," + data)).blob()), mime: d.mime, data, apercu: d.apercu };
  }
  async function ouvrirJoint(b) {   // l'appli Android range le fichier et l'ouvre ; une ancienne version ne sait pas encore
    b.disabled = true;
    try {
      const f = await mediaDe(b.dataset.nom), dit = b.textContent;
      if (window.QgAppli?.fichier) return window.QgAppli.fichier(dit, f.mime, f.data);
      const a = el("a"); a.href = f.url; a.download = dit; a.click();
    } catch { b.classList.add("ch-absente"); b.title = "File unavailable. Try again."; } finally { b.disabled = false; }
  }
  async function telechargerPhoto(b, image) {
    const { src, dataset: { nom, fichier } } = image;
    if (!src.startsWith("blob:")) return;
    if (!window.QgAppli?.fichier) {
      const lien = el("a");
      lien.href = src;
      lien.download = fichier || nom || "photo";
      lien.click();
      return;
    }
    b.disabled = true;
    try {
      const original = await (await fetch(src)).blob();
      window.QgAppli.fichier(nom || "photo", original.type, await encoderBloc(original));
    } catch {
      b.title = "Photo unavailable. Try again.";
    } finally { b.disabled = false; }
  }
  function zoomPhoto(dialogue) {
    const image = dialogue.querySelector("img"), doigts = new Map();
    image.draggable = false;
    let zoom = 1, x = 0, y = 0, debut, dernier;
    // Garder le même détail sous les doigts, même quand leur centre se déplace.
    function placer(niveau, avant, apres = avant) {
      const w = image.clientWidth, h = image.clientHeight;
      if (!w || !h || !image.naturalWidth) return;
      const ajustement = Math.min(w / image.naturalWidth, h / image.naturalHeight);
      const z = Math.max(1, Math.min(12, niveau));
      function axe(position, taille, naturel, a, b) {
        const limite = Math.max(0, (naturel * ajustement * z - taille) / 2);
        const cible = b - taille / 2 + (position + taille / 2 - a) * z / zoom;
        return Math.max(-limite, Math.min(limite, cible));
      }
      x = axe(x, w, image.naturalWidth, avant.x, apres.x);
      y = axe(y, h, image.naturalHeight, avant.y, apres.y);
      zoom = z;
      image.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
      image.classList.toggle("ch-agrandie", zoom > 1);
    }
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    function prise() {
      const [a, b = a] = doigts.values();
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, ecart: Math.max(1, distance(a, b)) };
    }
    image.onpointerdown = e => {
      if (e.button || doigts.size >= 2) return;
      image.setPointerCapture(e.pointerId);
      doigts.set(e.pointerId, e);
      debut = doigts.size === 1 ? e : null;
      if (!debut) dernier = null;
    };
    image.onpointermove = e => {
      if (!doigts.has(e.pointerId)) return;
      if (debut && distance(e, debut) > 8) debut = dernier = null;
      const avant = prise();
      doigts.set(e.pointerId, e);
      const apres = prise();
      placer(zoom * apres.ecart / avant.ecart, avant, apres);
    };
    image.onpointerup = e => {
      if (!doigts.delete(e.pointerId) || !debut || e.timeStamp - debut.timeStamp > 350) return;
      if (dernier && e.timeStamp - dernier.timeStamp < 350 && distance(e, dernier) < 32) {
        placer(zoom > 1 ? 1 : 3, e);
        dernier = null;
      } else dernier = e;
    };
    image.onlostpointercapture = e => { if (doigts.delete(e.pointerId)) debut = dernier = null; };
    image.onwheel = e => {
      e.preventDefault();
      placer(zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.1 : 0.002)), e);
    };
    dialogue.onkeydown = e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const pas = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (pas && zoom > 1) {
        e.preventDefault();
        placer(zoom, { x: 0, y: 0 }, { x: pas[0] * image.clientWidth / 4, y: pas[1] * image.clientHeight / 4 });
        return;
      }
      if (!["+", "=", "-", "0"].includes(e.key)) return;
      e.preventDefault();
      placer(e.key === "0" ? 1 : zoom * (e.key === "-" ? 0.5 : 2), { x: image.clientWidth / 2, y: image.clientHeight / 2 });
    };
    dialogue.addEventListener("close", () => {
      doigts.clear(); debut = dernier = null;
      zoom = 1; x = y = 0;
      image.style.transform = "";
      image.classList.remove("ch-agrandie");
    });
  }

  const chargerImages = (zone) => zone.querySelectorAll(":is(img, audio, video)[data-nom]:not([src])").forEach((i) => regard.observe(i));

  /* ---- un message ---- */
  function pli(cle, classe, tete, dedans) {   // le contenu n'existe que déplié : mille gestes ne pèsent rien
    const d = el("details", classe), s = el("summary");
    d.dataset.pli = cle; s.append(...tete, icone("replier", "ch-chevron")); d.append(s);
    if (ouverts.has(cle)) { d.open = true; d.append(...dedans()); }
    return d;
  }
  const point = (etat) => el("i", "ch-point ch-" + etat);
  function geste(b, cle) {
    if (b.t === "texte") { const d = el("div", "ch-texte ch-dit"); d.append(TEXTE(b.x)); return d; }
    const tete = [icone(b.g), el("b", "", b.nom), el("span", "ch-quoi", b.quoi || "")];
    if (b.etat !== "ok") tete.push(b.etat === "en_cours" ? point("cours") : el("span", "ch-rate", b.etat === "erreur" ? "failure" : "stopped"));
    return pli(cle, "ch-geste", tete, () => { const p = el("pre", "", [b.quoi, b.sortie].filter(Boolean).join("\n\n") || "Nothing to show."); p.tabIndex = 0; return [p]; });
  }
  function resumer(outils) {
    const n = {};
    outils.forEach((b) => { n[b.g in GENRES ? b.g : "autre"] = (n[b.g in GENRES ? b.g : "autre"] || 0) + 1; });
    return Object.entries(n).map(([g, x]) => compter(x, GENRES[g])).join(", ");
  }
  function groupe(cle, liste, vif) {
    const dernier = liste.at(-1)[1], actif = vif && dernier.etat === "en_cours", seul = liste.length === 1;
    if (seul) return geste(dernier, cle);
    const rate = liste.filter(([, b]) => b.etat === "erreur").length;
    const tete = actif ? [icone(dernier.g), el("b", "", dernier.nom), el("span", "ch-quoi", dernier.quoi || ""), el("span", "ch-compte", String(liste.length)), point("cours")]
      : [icone(dernier.g), el("span", "ch-quoi", resumer(liste.map(([, b]) => b))), ...(rate ? [el("span", "ch-rate", compter(rate, ["failure", "failures"]))] : [])];
    return pli(cle, "ch-geste ch-groupe", tete, () => liste.map(([r, b]) => geste(b, cle + "." + r)));
  }
  function agent(b, cle, vif) {
    const gestes = b.gestes || [], outils = gestes.filter((g) => g.t === "outil"), actif = vif && b.etat === "en_cours", dernier = outils.at(-1);
    const nom = el("span", "ch-agent-nom"), sous = el("span", "ch-quoi");
    nom.append(el("b", "", b.nom || "Agent"), ...(b.quoi ? [el("span", "", b.quoi)] : []));
    const total = outils.length + (b.avant || 0);
    sous.textContent = actif ? (dernier ? dernier.nom + " " + (dernier.quoi || "") : "Starting") : b.etat === "erreur" ? "Failed" : b.etat === "arrete" ? "Stopped" : "Done" + (total ? " · " + compter(total, ["action", "actions"]) : "");
    const texte = el("span", "ch-agent-texte"); texte.append(nom, sous);
    return pli(cle, "ch-agent", [icone("agent"), texte, point(actif ? "cours" : b.etat === "ok" || b.etat === "en_cours" ? "ok" : "erreur")], () => {
      const boite = el("div", "ch-agent-corps");
      if (b.avant) boite.append(el("p", "ch-note", compter(b.avant, ["earlier action", "earlier actions"])));
      gestes.forEach((g, i) => boite.append(geste(g, cle + "." + ((b.avant || 0) + i))));
      if (b.x) { const d = el("div", "ch-texte ch-rendu"); d.append(el("p", "ch-note", "Report"), TEXTE(b.x)); boite.append(d); }
      if (!boite.children.length) boite.append(el("p", "ch-note", "No actions yet."));
      return [boite];
    });
  }
  const urlsOriginales = new WeakMap();
  const libererApercu = typeof FinalizationRegistry === "function" ? new FinalizationRegistry((url) => URL.revokeObjectURL(url)) : null;
  function imageLocale(x, dit) {   // pas encore au QG : l'image est dans la page, mais s'ouvre en grand comme les autres
    if (!x.mime.startsWith("image/")) return el("span", "ch-note", x.nom || "File");
    const b = TEXTE.image("", dit), i = b.firstChild;
    delete i.dataset.nom;
    if (x.original) {
      if (!urlsOriginales.has(x)) {
        const url = URL.createObjectURL(x.original);
        urlsOriginales.set(x, url);
        libererApercu?.register(x, url);
      }
      i.src = urlsOriginales.get(x);
    } else i.src = "data:" + x.mime + ";base64," + x.data;
    return b;
  }
  function bulle(m, cle) {
    const boite = el("div", "ch-bulle");
    const noms = m.images || [];
    if (noms.length) {
      const g = el("div", "ch-images");
      noms.forEach((x) => { if (typeof x === "string") {
        const boutonImage = TEXTE.image(x, "Image sent");
        boutonImage.firstChild.dataset.fichier = m.imageNames?.[x] || "photo";
        return g.append(boutonImage);
      } g.append(imageLocale(x, "Image sent")); });
      boite.append(g);
    }
    for (const file of m.attachments || []) {
      boite.append(bouton("joint", "", { texte: file.name, classe: "calme ch-joint", nom: file.id }));
    }
    const [entete, cite] = /^((?:> .*\n)+)\n(?=[^])/.exec(m.texte || "") || ["", ""], texte = (m.texte || "").slice(entete.length);
    if (cite) boite.append(el("blockquote", "ch-cite", cite.replace(/^> /gm, "").trim()));
    if (texte) {
      const long = texte.length > 900 || texte.split("\n").length > 14, t = el("p", "ch-mot" + (long && !ouverts.has(cle) ? " ch-court" : ""), texte);
      boite.append(t);
      if (long) boite.append(bouton("long", "", { classe: "calme", texte: ouverts.has(cle) ? "Collapse" : "Read more", cle }));
    }
    return boite;
  }
  /* Écouter et Copier prennent ce qui est à l'écran : tour fini, la réponse seule, sans les textes rangés sous « A travaillé ». */
  const texteDe = (m) => {
    const l = m.blocs?.length ? m.blocs.filter(([, b]) => b.t === "texte" && b.x.trim()).map(([, b]) => b.x) : [m.texte || ""];
    return (travaille(m) ? l.slice(-1) : l).filter(Boolean).join("\n\n");
  };
  const signer = (liste) => liste.map(([r, b]) => r + ":" + b.v + b.etat).join();
  const plis = (cle) => [...ouverts].filter((x) => x === cle || x.startsWith(cle + ".")).join();

  function segments(m) {
    const vif = EN_VOL.includes(m.etat), sortie = [], ajouts = [...(m.ajouts || [])];
    let outils = [];
    const ranger = () => {
      if (!outils.length) return;
      const l = outils, cle = m.id + ":" + l[0][0], actif = vif && l === outils;
      sortie.push({ k: "o" + l[0][0], s: signer(l) + vif + plis(cle), faire: () => groupe(cle, l, actif) });
      outils = [];
    };
    const glisser = (rang) => {
      while (ajouts.length && ajouts[0].rang <= rang) {
        const a = ajouts.shift(), cle = m.id + ":a" + (a.client || a.t);
        ranger();
        sortie.push({ k: "a" + (a.client || a.t), s: String(ouverts.has(cle)), faire: () => { const d = el("div", "ch-moi"); d.append(...signature(a), bulle(a, cle)); return d; } });
      }
    };
    for (const paire of m.blocs || []) {
      const [r, b] = paire;
      glisser(r);
      if (b.t === "outil") { outils.push(paire); continue; }
      if (b.t === "texte" && !b.x.trim()) continue;
      ranger();
      const cle = m.id + ":" + r;
      if (b.t === "agent") sortie.push({ k: "g" + r, s: b.v + b.etat + vif + plis(cle), faire: () => agent(b, cle, vif) });
      else sortie.push({ k: "t" + r, s: b.v + ":" + b.x.length, faire: () => { const d = el("div", "ch-texte"); d.append(TEXTE(b.x)); return d; } });
    }
    ranger(); glisser(Infinity);
    if (!(m.blocs || []).length && m.texte) sortie.push({ k: "t", s: String(m.texte.length), faire: () => { const d = el("div", "ch-texte"); d.append(TEXTE(m.texte)); return d; } });
    return replierTravail(m, sortie);
  }
  const travaille = (m) => m.etat === "fini" && (m.blocs || []).some(([, b]) => b.t !== "texte") && (m.blocs || []).some(([, b]) => b.t === "texte" && b.x.trim());
  /* Tour fini : seule la réponse reste, tout ce qui l'a précédée se range derrière une ligne. Ce que VJ a écrit reste visible. */
  function replierTravail(m, sortie) {
    if (!travaille(m)) return sortie;
    const fin = sortie.findLast((x) => x.k[0] === "t"), siens = sortie.filter((x) => x.k[0] === "a"), dedans = sortie.filter((x) => x !== fin && x.k[0] !== "a"), cle = m.id + ":w";
    if (!dedans.length) return sortie;
    const ouvert = ouverts.has(cle), gestes = (m.blocs || []).filter(([, b]) => b.t !== "texte").length;
    return [{ k: "w", s: ouvert ? dedans.map((x) => x.k + x.s).join("|") : "", faire: () => pli(cle, "ch-geste ch-travail", [el("span", "", "Worked for" + (m.fin ? " " + duree(m.fin - m.debut) : "")), el("span", "ch-compte", compter(gestes, ["action", "actions"]))],
      () => { const d = el("div", "ch-travail-corps"); dedans.forEach((x) => d.append(x.faire())); return [d]; }) }, ...siens, fin];
  }
  /* Dans l'espace partagé, le message écrit par l'autre personne porte son nom. */
  const signature = (m) => m.auteur ? [el("p", "ch-note", m.auteur)] : [];
  const avisable = (m, dernier) => !!(window.JEU?.avis && !ESPACE && dernier && !m.question && m.suites?.length);
  function pied(m, dernier) {
    const p = el("div", "ch-pied"), texte = texteDe(m), noms = new Set();
    p.dataset.garde = [m.id, m.etat, m.fichiers, texte.length, ouverts.has(m.id + ":f"), avisable(m, dernier)].join();
    const outils = (m.blocs || []).flatMap(([, b]) => b.t === "agent" ? b.gestes || [] : [b]).filter((b) => b.g === "fichier" && b.quoi);
    outils.forEach((b) => b.quoi.split(", ").forEach((x) => noms.add(x)));
    if (m.fichiers) p.append(pli(m.id + ":f", "ch-fichiers", [el("span", "", compter(m.fichiers, ["file changed", "files changed"]))], () => { const u = el("ul"); [...noms].forEach((x) => u.append(el("li", "", x))); return [u]; }));
    const rang = el("div", "ch-actes");
    rang.append(el("span", "ch-note", [heure(m.fin || m.debut), m.fin && m.blocs && !travaille(m) ? duree(m.fin - m.debut) : "", m.etat === "arrete" ? (m.erreur ? "reply interrupted" : "stopped") : ""].filter(Boolean).join(" · ")));
    if (texte) {
      rang.append(bouton("citer", "Quote reply", { ico: "citer", classe: "calme", id: m.id }), bouton("copier", "Copy reply", { ico: "copier", classe: "calme", id: m.id }));
    }
    if (avisable(m, dernier)) rang.append(bouton("avis", "Give feedback on these ideas", { ico: "mot", classe: "calme" }));
    if (texte) window.ECOUTER?.(rang, "chat:" + m.id, () => texte.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/```[\s\S]*?(```|$)/g, ""), "Listen to reply", dernier);
    p.append(rang);
    return p;
  }
  function vif(m) {
    const d = el("div", "ch-vif"), dernier = (m.blocs || []).at(-1)?.[1];
    const dit = m.etat === "arret" ? "Stopping" : !dernier ? "Starting" : dernier.etat === "en_cours" ? "In progress" : dernier.t === "texte" ? "Writing" : "Thinking";
    const t = el("span", "ch-duree"); t.dataset.debut = m.debut; t.textContent = duree(Date.now() / 1000 - m.debut);
    d.append(point("cours"), el("span", dit === DITS.travaille ? "ui-lu" : "", dit), t);
    return d;
  }
  function interruption(m, dernier) {
    if (m.reprise) {
      const d = el("div", "ch-panneau"), date = new Date(m.reprise * 1000);
      const jourReprise = date.toDateString() === new Date().toDateString() ? "" : " on " + date.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
      d.setAttribute("role", "status");
      const message = m.reseau ? "Connection interrupted. Resuming automatically when the engine responds." :
        "Quota reached. Resuming automatically" + jourReprise + " at " + heure(m.reprise) + ".";
      d.append(el("p", "", message),
        bouton("annulerReprise", "", { texte: "Cancel automatic resume", classe: "calme", id: m.id }));
      return d;
    }
    const d = el("div", "ch-panneau ch-panne"); d.setAttribute("role", "alert");
    d.append(el("p", "", m.erreur || "The reply stopped before it finished."));
    if (dernier) {
      const ligne = el("div", "ch-continuer");
      ligne.append(bouton("continuer", "", { texte: "Continue", ico: "suite", classe: "fort", id: m.id }));
      ligne.append(bouton("modele", "", { texte: "Switch model", classe: "calme" }));
      d.append(ligne);
    }
    return d;
  }
  function apres(m) {   // les autres suites (la première attend dans le champ), ou la question qui bloque
    const q = m.question, boite = el("div", q ? "ch-panneau ch-question" : "ch-suites");
    if (q) boite.append(el("p", "", q.texte));
    if (q?.native) {
      const formulaire = el("div", "ch-actes");
      formulaire.dataset.question = q.id;
      boite.append(formulaire);
      q.choix.forEach((choix, value) => {
        if (!q.multiple) {
          formulaire.append(bouton("reponse-native", "", { texte: choix, classe: "ch-suite", value }));
          return;
        }
        const label = el("label", "ch-note"), choixMultiple = el("input");
        choixMultiple.type = "checkbox"; choixMultiple.value = value;
        label.append(choixMultiple, document.createTextNode(choix));
        formulaire.append(label);
      });
      if (q.libre) {
        const reponse = el("input", "ui-input");
        reponse.type = "text"; reponse.placeholder = "Your reply"; reponse.setAttribute("aria-label", "Your reply");
        formulaire.append(reponse, bouton("reponse-native", "", { texte: "Reply", classe: "ch-suite" }));
      } else {
        post("chat_ack", { fil: m.fil, question: q.id }).catch(() => {});
      }
      return boite;
    }
    (q ? q.choix : m.suites.slice(1)).forEach((x) => boite.append(bouton(q ? "choix" : "proposer", "", { texte: x, ico: q ? "" : "suite", classe: "ch-suite" })));
    return boite;
  }

  const reglageNeuf = () => { const c = lire(CHOIX, {}); return { modele: c.modele || DEFAUT.modele, effort: c.effort || DEFAUT.effort, voie: voieSure(c.voie) }; };

  /* ---- la dictée vit hors de la vue : changer de page ou d'appli ne l'arrête pas, seul le bouton la finit ---- */
  let dictee = null;   // { etape: demande, ecoute, envoi ou rate ; ou, r, son }
  const importsPhotos = new Set();
  function attente() {
    if (dictee) return "after dictation";
    if (importsPhotos.size || sauvegardes.size) return "after saving";
    if (echecs.size) return "waiting, could not save";
  }
  const ondes = el("div", "ch-ondes"); ondes.hidden = true; ondes.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 32; i++) ondes.append(el("i"));
  const appli = (oui) => window.QgAppli?.ecoute(oui);   // l'appli Android garde le micro ouvert quand elle passe derrière
  async function ecouterVoix(ou) {
    const d = dictee = { etape: "demande", ou };
    window.dispatchEvent(new CustomEvent("qg-lecture", { detail: null }));   // sinon le micro entend la lecture
    let flux, son;
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: true });
      const morceaux = [], r = d.r = new MediaRecorder(flux, { audioBitsPerSecond: 32000 });   // une demi-heure tient dans un envoi
      son = new AudioContext();
      const mesure = son.createAnalyser(), pris = new Float32Array(mesure.fftSize);
      son.createMediaStreamSource(flux).connect(mesure);
      r.ondataavailable = (e) => e.data.size && morceaux.push(e.data);
      r.onstop = () => { flux.getTracks().forEach((t) => t.stop()); son.close(); appli(false); d.son = new Blob(morceaux, { type: r.mimeType }); envoyerDictee(); };
      r.start(1000); d.etape = "ecoute"; appli(true);
      for (const b of ondes.children) b.style.scale = "";
      let vu = 0;
      const tracer = (t) => {
        if (d.etape !== "ecoute") return;
        requestAnimationFrame(tracer);
        if (t - vu < 60) return;
        vu = t; mesure.getFloatTimeDomainData(pris);
        const b = ondes.firstChild; b.style.scale = "1 " + Math.min(1, .12 + 5 * Math.sqrt(pris.reduce((n, x) => n + x * x, 0) / pris.length)).toFixed(2); ondes.append(b);
      };
      requestAnimationFrame(tracer);
    } catch (e) { dictee = null; flux?.getTracks().forEach((t) => t.stop()); son?.close(); throw e; }
  }
  /* Un envoi raté garde la voix : le micro la renvoie. */
  async function envoyerDictee() {
    const { ou, son } = dictee;
    dictee.etape = "envoi"; V?.peindreDictee();
    let t = "", souci = "";
    try {
      const u = await new Promise((ok, ko) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = ko; l.readAsDataURL(son); });
      const d = await post("vocal", { audio: u.split(",")[1], mime: son.type || "audio/webm" }, { chemin: "/vocal", delai: 70000 });
      t = /[\p{L}\p{N}]/u.test(d.transcription) ? d.transcription.trim() : "";   // du silence revient en points
      if (d.limite && d.limite !== "empty transcription") throw new Error(d.limite);
      if (t) brouillon(ou, [brouillon(ou).trimEnd(), t].filter(Boolean).join(" ")); else souci = "No speech detected.";
      dictee = null;
    } catch (e) { dictee.etape = "rate"; souci = "Your recording is saved. Tap the microphone to retry transcription."; }
    V?.recevoirDictee(ou, t, souci);
  }

  /* ---- la vue ---- */
  let enLecture;
  function listeCommune() {
    return enLecture ||= post("chat_liste").then(d => {
      BR.ecrire(COPIE, { ...d, fils: d.fils.slice(0, 80) });
      return d;
    }).finally(() => { enLecture = null; });
  }
  let reprise = null;
  function monter(conteneur, donnees, outils, { conversation, proposition } = {}) {
    const fin = new AbortController(), minuteries = [];
    const quitte = { signal: fin.signal };
    const S = { fil: null, d: null, neuf: null, projet: null, ...reglageNeuf(), choisi: false, images: [], colle: true, coupe: false, perdu: "", offre: "", prise: "", ecartee: "", cite: "", liste: BR.lire(COPIE), tout: new Set(), replis: new Set(lire(REPLIS, [])), cherche: "" };
    const cleListe = CHAT + ".positionListe";
    let places = {};
    try { places = JSON.parse(sessionStorage.getItem(cleListe)) || {}; } catch {}
    if (Array.isArray(places.tout)) S.tout = new Set(places.tout);
    let cibleListe = places.liste, filtreAffiche = "";
    let pistes = null;
    let frappe = 0;
    let suivi = new AbortController(), requete = null, relire = false, dessinPrevu = 0;
    V = { etatPieces, actualiserTexte, position, arrive, rendre, dessiner, restaurer, reprendreBrouillon, peindreDictee, recevoirDictee,
      reprendreLecture() {
        if (!S.fil || lecture?.fil !== S.fil || !S.colle || lieuAttendu) return;
        lieuAttendu = lecture; lecture.plis?.forEach(c => ouverts.add(c)); peindre();
      } };

    /* la page */
    const racine = el("div", "ch"), cote = el("nav", "ch-liste"), groupes = el("div", "ch-groupes"), fil = el("section", "ch-fil");
    cote.setAttribute("aria-label", "Conversations"); fil.setAttribute("aria-label", "Conversation");
    cote.append(groupes, bouton("nouvelle", "New conversation", { ico: "ecrire", classe: "fort ch-nouvelle" }));
    const tete = el("header", "ch-tete"), titre = el("div", "ch-titre"), defile = el("div", "ch-defile"), messages = el("div", "ch-messages"), dit = el("p", "ui-lu"), etat = el("p", "ch-etat");
    dit.setAttribute("role", "status"); etat.setAttribute("role", "status");
    const menuBtn = bouton("menu", "Conversation options", { ico: "menu", classe: "calme" }), menu = el("div", "ui-options ui-actions-menu");
    menu.popover = "auto"; menu.id = "ch-menu"; menuBtn.setAttribute("popovertarget", "ch-menu");
    menu.append(
      bouton("epingler", "", { ico: "epingle", texte: "Pin", classe: "calme" }),
      bouton("renommer", "", { ico: "renommer", texte: "Rename", classe: "calme" }),
      bouton("nonlu", "", { ico: "nonlu", texte: "Mark as unread", classe: "calme" }),
      bouton("activite", "", { ico: "activite", texte: "View in Activity", classe: "calme" }),
      el("hr"), bouton("archiver", "", { ico: "archiver", texte: "Archive", classe: "calme" }));
    menu.querySelector('[data-act="activite"]').hidden = !!ESPACE;
    tete.append(bouton("retour", "All conversations", { ico: "retour", classe: "calme ch-retour" }), titre, menuBtn, menu);
    defile.tabIndex = -1; defile.append(messages);
    const descendre = bouton("descendre", "Jump to latest message", { ico: "bas", classe: "ch-descendre" });
    const saisie = el("form", "ch-saisie"), vignettes = el("div", "ch-vignettes"), citation = el("div", "ch-citation"), champ = el("div", "ch-champ"), rang = el("div", "ch-rang"), reglage = bouton("modele", "Switch model", { classe: "calme ch-reglage" }), fichier = el("input");
    /* Pas un <textarea> : Chrome sur Android ne laisse le clavier y coller aucune image. */
    champ.contentEditable = "true"; champ.setAttribute("role", "textbox"); champ.setAttribute("aria-multiline", "true"); champ.setAttribute("aria-label", "Message"); champ.dataset.dit = "Message";
    Object.defineProperty(champ, "value", { get: () => { const t = champ.innerText.replaceAll("\u00a0", " "); return t === "\n" ? "" : t; }, set: (t) => { champ.textContent = t; } });
    const viser = () => { champ.focus({ preventScroll: true }); const s = getSelection(); s.selectAllChildren(champ); s.collapseToEnd(); };
    /* La première suite attend dans le champ : Espace l'y dépose, Échap l'écarte. */
    const offre = el("div", "ch-offre"); offre.hidden = true;
    champ.enterKeyHint = DOIGT.matches ? "enter" : "send";
    fichier.type = "file"; fichier.multiple = true; fichier.hidden = true;
    reglage.setAttribute("aria-haspopup", "dialog");
    const micro = bouton("micro", "Dictate", { ico: "micro", classe: "calme ch-micro" }), stop = bouton("stop", "Stop reply", { ico: "stop", classe: "ch-stop" }), partir = bouton("", "Send", { ico: "envoyer", classe: "fort" });
    partir.type = "submit"; partir.removeAttribute("data-act");
    const imageBtn = bouton("image", "Attach file", { ico: "image", classe: "calme" });
    /* Chrome refuse les images que le clavier d'Android propose : la page lit elle-même la dernière image copiée. L’appli QG (android/) les reçoit du clavier. */
    const lireCopie = !!navigator.clipboard?.read && !/; wv\)/.test(navigator.userAgent), menuImage = el("div", "ui-options ui-actions-menu");
    menuImage.popover = "auto"; menuImage.id = "ch-menu-image"; if (lireCopie) imageBtn.setAttribute("popovertarget", "ch-menu-image");
    menuImage.append(bouton("coller", "", { ico: "copier", texte: "Paste copied image", classe: "calme" }), bouton("choisir-image", "", { ico: "image", texte: "Choose file", classe: "calme" }));
    const lecteur = el("span", "ch-lecteur"), autre = bouton("approche", "Suggest another approach", { ico: "autreApproche", classe: "calme" });
    rang.append(imageBtn, menuImage, reglage, lecteur, autre, micro, stop, partir);
    saisie.append(citation, vignettes, champ, offre, rang, fichier);
    const bas = el("div", "ch-bas"); bas.append(descendre, etat, ondes, saisie); peindreDictee();
    fil.append(tete, defile, bas, dit);
    const visionneuse = el("dialog", "ch-vue"), photoOuverte = el("img");
    const citerPhoto = bouton("citer-image", "Quote image", { ico: "citer" });
    const sauverPhoto = bouton("telecharger-image", "Download original", { ico: "telecharger" });
    visionneuse.setAttribute("aria-label", "Image");
    visionneuse.append(photoOuverte, bouton("fermer-image", "Close", { ico: "fermer" }), citerPhoto, sauverPhoto);
    const feuille = el("dialog", "ch-modeles"), feuilleTete = el("div", "ch-rang"), trouver = el("input"), choixListe = el("div", "ch-modeles-liste"), reflexion = el("div", "ch-reflexion"), niveaux = el("div", "ui-barre ui-segments");
    feuille.setAttribute("aria-label", "Choose model"); trouver.type = "search"; trouver.placeholder = "Find a model"; trouver.setAttribute("aria-label", "Find a model");
    niveaux.setAttribute("role", "group"); niveaux.setAttribute("aria-label", "Reasoning");
    EFFORTS.forEach(([id, nom]) => niveaux.append(bouton("effort", "", { texte: nom, classe: "calme", effort: id })));
    feuilleTete.append(bouton("fermer-modeles", "Back", { ico: "retour", classe: "calme" }), trouver); reflexion.append(el("h2", "", "Reasoning"), niveaux);
    const mode = el("div", "ch-reflexion"), titreMode = el("h2"), voies = el("div", "ui-barre ui-segments part");
    voies.setAttribute("role", "group"); voies.setAttribute("aria-label", "Mode");
    for (const [voie, nom] of Object.entries(VOIES)) { const b = bouton("voie", nom, { classe: "calme", voie }); b.append(el("span", "cap-logo")); voies.append(b); }
    mode.append(titreMode, voies);
    feuille.append(feuilleTete, choixListe, mode, reflexion);
    zoomPhoto(visionneuse);
    racine.append(cote, fil, visionneuse, feuille);
    conteneur.append(racine);
    document.body.classList.add("chat-plein");

    /* ---- adresse et écran ---- */
    const adresse = (id) => {
      if (window.QG_HERMES) return "#lanceur" + (id ? "/" + id : "");
      if (!ESPACE) return location.pathname + (id ? "?conversation=" + id : "");
      const comme = new URLSearchParams(location.search).get("comme");
      return location.pathname + "?" + (comme ? "comme=" + comme + "&" : "") + (id ? "conversation=" + id : "vue=chat");
    };
    const ecran = (nom) => { racine.dataset.ecran = nom; document.body.dataset.chat = nom; };
    let entree = "";
    const cleBrouillon = () => S.fil ? String(S.fil) : entree || "nouvelle";
    const envoiNeuf = (cle = entree) => file.findLast(x => !x.fil && !x.recu && (x.brouillon || "") === cle);
    const importePhotos = () => enImport(cleBrouillon()) || ["reception", "reprise"].includes(progres.get(cleBrouillon()));
    function restaurer() {
      if (!S.fil) {
        Object.assign(S, reglageNeuf());
        if (S.neuf && !file.some((x) => !x.fil && x.neuf === S.neuf)) {
          const envoi = envoiNeuf();
          if (envoi) S.neuf = envoi.neuf;
        }
      }
      peindre();
    }
    const comparer = el("button", "ui-btn calme", "Alternate version");
    comparer.type = "button"; comparer.hidden = true;
    bas.insertBefore(comparer, saisie);
    const pieceEtat = el("p", "ch-etat");
    pieceEtat.setAttribute("role", "status");
    bas.insertBefore(pieceEtat, saisie);
    function etatPieces(cle) {
      if (cle !== cleBrouillon()) return;
      pieceEtat.textContent = ({
        envoi:"Syncing photos…", attente:"Waiting to sync draft",
        format:"Photo could not sync. Check its format.",
        reception:"Receiving photos…", reprise:"Photos will be retrieved once reconnected"
      })[progres.get(cle)] || "";
      peindreSaisie();
    }
    function actualiserTexte(cle) {
      if (cle === cleBrouillon() && (S.fil || S.neuf)) {
        comparer.hidden = !conflits.has(cle);
        const t = brouillon(cle), j = joints.get(cle);
        if (!enImport(cle) && (S.cite !== (j?.cite || "") || !identiques(S.images, j?.images || []))) {
          S.cite = j?.cite || "";
          S.images = [...(j?.images || [])];
          vignetter(false);
        }
        if (champ.value !== t && (t || champ.value.trim())) {
          champ.value = t;
          if (document.activeElement === champ) viser();
        }
        grandir(); etatPieces(cle);
      }
      peindreListe();
    }
    comparer.onclick = () => {
      const cle = cleBrouillon(), distant = conflits.get(cle), date = dateLocale(cle);
      if (!distant) return;
      const ici = {texte:brouillon(cle), cite:S.cite, images:[...S.images]};
      const fen = el("dialog", "ch-modeles"), liste = el("div", "ch-modeles-liste");
      fen.setAttribute("aria-label", "Two versions of this draft");
      const choix = (lib, action) => {
        const b = el("button", "ui-btn calme", lib);
        b.type = "button";
        b.onclick = () => {
          fen.close();
          if (action && conflits.get(cle)?.rev === distant.rev && date === dateLocale(cle)) action();
        };
        return b;
      };
      function appliquer(version) {
        appliquerVersion(cle, version);
        noter(cle, distant.rev, version === distant ? dateLocale(cle) : -1);
        actualiserTexte(cle);
        programmer(0);
      }
      function montrer(nom, version) {
        liste.append(el("h2", "", nom));
        if (version.cite) liste.append(el("blockquote", "ch-cite", version.cite));
        if (version.texte) liste.append(el("p", "ch-version", version.texte));
        if (version.images.length) {
          const apercus = el("div", "ch-vignettes");
          for (const image of version.images) {
            const vignette = el("span", "ch-vignette");
            vignette.append(imageLocale(image, "Draft photo"));
            apercus.append(vignette);
          }
          liste.append(apercus);
        }
      }
      montrer("On this device", ici);
      liste.append(choix("Keep this version", () => appliquer(ici)));
      montrer("On the other device", distant);
      const vide = !distant.texte && !distant.cite && !distant.images.length;
      if (vide) liste.append(el("p", "ch-version", "Draft cleared or sent"));
      liste.append(choix(vide ? "Clear here too" : "Restore this version", () => appliquer(distant)));
      const autreCitation = ici.cite && distant.cite && ici.cite !== distant.cite ? "> " + distant.cite : "";
      const ensemble = [ici.texte, autreCitation, distant.texte !== ici.texte ? distant.texte : ""].filter(Boolean).join("\n\n");
      if (!vide && ensemble.length <= LONG_MAX) {
        liste.append(choix("Keep both", () => appliquer({texte:ensemble, cite:ici.cite || distant.cite,
          images:imagesUniques([...ici.images, ...distant.images])})));
      }
      fen.append(choix("Close"), liste);
      fen.addEventListener("close", () => fen.remove(), {once:true});
      racine.append(fen);
      COMMUN.modale(fen);
    };
    function reprendreBrouillon() {
      comparer.hidden = !conflits.has(cleBrouillon());
      const j = joints.get(cleBrouillon()), t = brouillon(cleBrouillon());
      S.cite = j?.cite || ""; S.images = imagesUniques(j?.images || []);
      if (champ.value !== t) { champ.value = t; if (document.activeElement === champ) viser(); }
      vignetter(false); grandir(); etatPieces(cleBrouillon());
    }
    function numeroter(id) {   // le champ garde ce qui s'y écrit ; seul un brouillon déjà rangé sous le numéro s'y ajoute
      const de = cleBrouillon(), avait = aBrouillon(String(id));
      S.fil = id; deplacer(de, cleBrouillon()); COMMUN.remplacer(adresse(id));
      if (!ESPACE) window.QG_REPRISE?.fil?.(id);
      for (const lot of importsPhotos) if (lot.cle === de) lot.cle = cleBrouillon();
      if (avait && de !== cleBrouillon()) reprendreBrouillon();
    }
    /* Le premier message visible et son décalage : ce qui grandit ou se replie au-dessus ne déplace pas la lecture. */
    let lieuAttendu = null;
    function repereLecture() {
      const h = defile.getBoundingClientRect().top;
      for (const e of messages.children) {
        const r = e.getBoundingClientRect();
        if (e.matches("article") && r.bottom > h + 1) {
          const plis = [...e.querySelectorAll("details[open][data-pli], button[data-act=long]")]
            .map(b => b.dataset.pli || b.dataset.cle).filter(c => ouverts.has(c));
          return { k: e.k, d: r.top - h, plis };
        }
      }
      return null;
    }
    function tenir(l) {
      const e = l && messages.la?.get(l.k);
      if (!e) return false;
      const r = e.getBoundingClientRect();
      defile.scrollTop += r.top - defile.getBoundingClientRect().top - Math.max(l.d, 1 - r.height);
      return true;
    }
    function position() {
      if (!S.fil) return null;
      return { fil: S.fil, ...(lieuAttendu || (!S.colle && repereLecture())) };
    }
    function quitterFil() {
      if (!S.fil || !S.d || lieuAttendu) return;
      const l = !S.colle && repereLecture();
      if (l) { lieux.set(S.fil, l); garderLecture({ fil: S.fil, ...l }); }
      else {
        lieux.delete(S.fil);
        if (lecture?.fil === S.fil) garderLecture(null);
      }
    }
    function entrer(id, neuf = null, raccourci = "") {   // change de conversation sans toucher à l'adresse
      if (String(proposition?.fil) !== String(id)) proposition = null;
      quitterFil();
      memoriserListe();
      suivi.abort(); suivi = new AbortController();
      const meme = connus.get(id);
      if (id && String(reprise?.fil) === String(id)) {
        lieuAttendu = reprise.k != null && Number.isFinite(reprise.d)
          ? { fil: id, k: reprise.k, d: reprise.d, plis: Array.isArray(reprise.plis) ? reprise.plis : [] } : null;
        lieux.delete(id);
        if (lieuAttendu || lecture?.fil === id) garderLecture(lieuAttendu);
        else lectureModifiee = true; // une ancienne copie IndexedDB ne doit pas déplacer la reprise
      } else lieuAttendu = lieux.get(id) || (lecture?.fil === id ? lecture : null);
      reprise = null;
      lieuAttendu?.plis?.forEach(c => ouverts.add(c));
      if (entree && !raccourci) S.projet = "";
      entree = raccourci;
      if (entree === CALCUL_ASTRO) S.projet = "astro";
      if (!id) titre.dataset.dit = "";
      Object.assign(S, { fil: meme ? meme.fil.id : id, d: meme || null, neuf, colle: true, coupe: false, perdu: "", choisi: false }, id ? reglageDe(meme?.fil || {}) : reglageNeuf());
      feuille.close();
      libererPhotos();
      messages.la?.clear(); messages.replaceChildren(); messages.scrollTop = 0;
      reprendreBrouillon(); etat.textContent = "";
      ecran("fil"); peindre();
      if (id && !ESPACE) window.QG_REPRISE?.fil?.(id);
      if (id) suivre(suivi.signal);
      if (BUREAU.matches && !DOIGT.matches) viser();
    }
    function lister() { proposition = null; quitterFil(); lieuAttendu = null; if (entree) S.projet = ""; entree = ""; feuille.close(); suivi.abort(); Object.assign(S, { fil: null, d: null, neuf: null }); ecran("liste"); cibleListe = placeListe(); peindre(); relever(); }
    function aller(id) { if (id === S.fil && id) return ecran("fil"); COMMUN.pousser({ chat: 1 }, adresse(id || "nouvelle")); id ? entrer(id) : entrer(null, "n" + Date.now()); }
    const ouvrirDialogue = COMMUN.modale;
    function naviguer(id) {
      if (id === CALCUL_ASTRO) {
        entrer(null, envoiNeuf(CALCUL_ASTRO)?.neuf || "n" + Date.now(), CALCUL_ASTRO);
        restaure.then(() => {
          if (fin.signal.aborted || cleBrouillon() !== CALCUL_ASTRO || aBrouillon(CALCUL_ASTRO) || envoiNeuf()) return;
          brouillon(CALCUL_ASTRO, DEMANDE_ASTRO);
          reprendreBrouillon();
          peindreSaisie();
        });
      } else if (id?.startsWith("projet:")) {
        try { S.projet = decodeURIComponent(id.slice(7)); } catch { S.projet = ""; }
        entrer(null, "n" + Date.now());
      } else if (id && id !== "nouvelle") entrer(id);
      else if (id || BUREAU.matches) entrer(null, "n" + Date.now());
      else lister();
    }
    function retour() { if (history.state?.chat) history.back(); else { history.replaceState({ liste: 1 }, "", adresse()); lister(); } }
    monter.naviguer = naviguer; monter.retour = retour;
    /* Le champ du haut de page filtre la liste sur place. */
    monter.filtrer = (q) => {
      clearTimeout(frappe);
      if (q !== S.cherche) frappe = setTimeout(() => {
        memoriserListe();
        S.cherche = q;
        cibleListe = placeListe() || { haut: 0 };
        const copie = BR.lire(COPIE);
        if (copie.fils) {
          const cle = q.toLowerCase();
          filtreAffiche = q;
          listeComplete = false;
          S.liste = { ...copie, fils: copie.fils.filter(f => !cle || [f.titre, f.projet, f.apercu].some(x => x?.toLowerCase().includes(cle))) };
          peindreListe();
        }
        relever();
      }, q ? 250 : 0);
    };

    /* ---- la liste ---- */
    // Le téléphone fait défiler la page, le bureau seulement la colonne du Chat.
    const placeListe = () => S.cherche ? (places.recherche?.q === S.cherche ? places.recherche : null) : places.liste;
    const colonne = () => BUREAU.matches ? cote : document.scrollingElement;
    function memoriserListe() {
      if (!cote.clientHeight || cibleListe || filtreAffiche !== S.cherche) return;
      const haut = colonne().scrollTop;
      const bord = BUREAU.matches ? cote.getBoundingClientRect().top : 0;
      const ligne = haut && [...groupes.querySelectorAll(".ch-glisser")].find(l => l.getBoundingClientRect().bottom > bord);
      const place = { haut, q: S.cherche };
      if (ligne) Object.assign(place, { id: ligne.dataset.glisser, d: ligne.getBoundingClientRect().top - bord });
      places[S.cherche ? "recherche" : "liste"] = place;
      places.tout = [...S.tout];
      try { sessionStorage.setItem(cleListe, JSON.stringify(places)); } catch {}
    }
    function replacerListe() {
      if (!cibleListe || !cote.clientHeight || filtreAffiche !== S.cherche) return;
      const { haut, id, d } = cibleListe;
      const ligne = id && groupes.querySelector('.ch-glisser[data-glisser="' + CSS.escape(id) + '"]');
      if (!ligne && !listeComplete) return; // la copie hors ligne est limitée à 80 fils
      const zone = colonne(), bord = BUREAU.matches ? cote.getBoundingClientRect().top : 0;
      zone.scrollTop = ligne ? zone.scrollTop + ligne.getBoundingClientRect().top - bord - d : haut;
      cibleListe = null;
    }
    let listeComplete = false;
    async function relever() {
      const mot = S.cherche;
      try {
        const d = await (mot ? post("chat_liste", { cherche: mot }, quitte) : listeCommune());
        if (fin.signal.aborted || mot !== S.cherche) return;
        const catalogueChange = JSON.stringify(d.modeles) !== JSON.stringify(S.liste.modeles);
        filtreAffiche = mot;
        listeComplete = true;
        S.liste = d;
        if (!S.fil && d.modeles?.every((m) => m.id !== S.modele)) S.modele = DEFAUT.modele;
        if (feuille.open && choix && catalogueChange) peindreModeles();
        peindreListe(); peindreTete(); peindreSaisie();
      } catch (e) { /* la copie reste affichée */ }
    }
    const groupesChat = JSON.parse(document.getElementById("groupes-projets")?.textContent || "{}").groupes || {};
    const nomProjet = (id) => {
      const nom = groupesChat[id]?.nom || JOLIS[id] || (S.liste.projets || []).find((p) => p.id === id)?.nom || id || "Other";
      return nom === id ? nom[0].toUpperCase() + nom.slice(1).replace(/[-_]+/g, " ") : nom;
    };
    /* Un fil ouvert est lu. Les choix restent disponibles dans le message. */
    const etatDe = (f) => f.id === S.fil && ["fini", "attend"].includes(f.etat) ? "" : f.etat || "";
    const dire = (f) => { const e = etatDe(f), t = f.depuis && ["travaille", "doute"].includes(e) ? quand(f.depuis) : ""; return !e && f.id !== S.fil && aBrouillon(String(f.id)) ? "Draft" : e ? DITS[e] + (t ? " " + t : "") : quand(f.maj); };
    function moteurModele(modele) {
      return S.liste.modeles?.find(m => m.id === modele)?.moteur ||
        (modele?.startsWith("claude") ? "claude" : modele?.startsWith("gpt") ? "chatgpt" : "");
    }
    function logoMoteur(moteur) {
      const s = el("span", "cap-logo");
      s.dataset.logo = {claude: "claude", chatgpt: "codex", external: ""}[moteur] || "";
      s.setAttribute("aria-hidden", "true");
      return s;
    }
    function repereVoie(f) {
      const voie = f.source === "t3" ? "t3" : f.voie;
      const moteur = f.moteur || moteurModele(f.modele);
      const mode = voie === "t3" ? "T3" : voie === "direct" && moteur !== "external" ? "Live H3 Deck" : nomVoie(voie, moteur);
      if (!mode) return null;
      const s = el("span", "ch-voie");
      const famille = {hermes: "Hermes", claude: "Claude", chatgpt: "Codex", external: "External"}[moteur];
      const nom = voie === "t3" || !famille ? mode : famille + " · " + mode;
      s.title = nom;
      s.setAttribute("role", "img");
      s.setAttribute("aria-label", nom);
      if (voie === "t3") s.textContent = "T3";
      else {
        const logo = logoMoteur(moteur);
        if (logo.dataset.logo) s.append(logo);
        if (voie === "hermes") {
          const badge = el("span", `cap-logo${logo.dataset.logo ? " ch-hermes" : ""}`);
          badge.dataset.logo = "hermes";
          badge.setAttribute("aria-hidden", "true");
          s.append(badge);
        }
      }
      return s;
    }
    function ligne(f) {
      const e = etatDe(f), b = el("button", "ch-ligne" + (["fini", "echec"].includes(e) ? " ch-neuve" : ""));
      b.type = "button"; b.dataset.act = "ouvrir"; b.dataset.id = f.id;
      if (f.id === S.fil) b.setAttribute("aria-current", "true");
      const signe = repereVoie(f);
      if (signe) b.append(signe);
      b.append(el("span", "ch-nom", f.titre));
      if (e === "travaille") { const n = el("span", "ch-note ch-statut ch-travaille", quand(f.depuis)); n.prepend(point("cours"), el("span", "ui-lu", DITS[e] + " ")); b.append(n); }
      else if (dire(f)) b.append(el("span", "ch-note" + (e ? " ch-statut ch-" + e : ""), dire(f)));
      const ligne = el("div", "ch-glisser"), actions = el("div", "ch-ranger");
      const ajouter = (act, texte) => actions.append(bouton(act, "", { texte, id: f.id, classe: "calme" }));
      if (f.archive) ajouter("restaurer", "Show again");
      else ajouter("ranger", "Archive");
      ligne.dataset.glisser = f.id;
      if (f.rappel) ligne.dataset.rappel = f.rappel;
      ligne.append(b, actions);
      return ligne;
    }
    // La liste peut changer d'ordre pendant le geste. Garder le fil sous le doigt jusqu'au lâcher.
    let geste = null, ouverte = null, clicIgnore = null;
    function placer(l, x, action = "") {
      l.style.setProperty("--ch-x", x + "px");
      if (action) l.dataset.balayage = x < 0 ? "gauche" : "droite";
      else delete l.dataset.balayage;
    }
    function refermer() {
      if (!ouverte) return;
      ouverte.classList.remove("ch-decale");
      placer(ouverte, 0);
      ouverte = null;
    }
    function montrerActions(l) {
      refermer();
      ouverte = l;
      placer(l, -l.lastElementChild.offsetWidth);
      l.classList.add("ch-decale");
    }
    groupes.addEventListener("focusin", e => {
      if (e.target.closest(".ch-ranger") && e.target.matches(":focus-visible")) montrerActions(e.target.closest(".ch-glisser"));
    });
    groupes.addEventListener("keydown", e => {
      if (e.key === "Escape" && ouverte) { ouverte.firstElementChild.focus(); refermer(); e.stopPropagation(); }
    });
    document.addEventListener("pointerdown", e => {
      clicIgnore = null;
      if (ouverte && !ouverte.contains(e.target)) refermer();
    }, quitte);
    groupes.addEventListener("pointerdown", e => {
      const l = e.target.closest(".ch-glisser");
      if (!l || !e.isPrimary || e.button !== 0 || geste || l.dataset.sortie) return;
      const largeur = l.clientWidth, boutons = l.lastElementChild.offsetWidth;
      geste = { l, id: l.dataset.glisser, pointeur: e.pointerId, x: e.clientX, y: e.clientY, largeur, boutons,
        depart: l === ouverte ? -boutons : 0, direct: !l.querySelector('[data-act="restaurer"]'), action: false };
    });
    groupes.addEventListener("pointermove", e => {
      const g = geste;
      if (!g || g.pointeur !== e.pointerId) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.horizontal) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
        if (Math.abs(dx) < Math.abs(dy) * 1.3) { geste = null; return; }
        g.horizontal = true;
        g.l.setPointerCapture(e.pointerId);
        g.l.classList.add("ch-touche");
        g.l.classList.remove("ch-decale");
        ouverte = null;
      }
      const x = g.position = Math.max(-g.largeur, Math.min(g.direct && !g.depart ? g.largeur : 0, g.depart + dx));
      // Depuis le tiroir ouvert, le geste sert seulement à le refermer.
      const seuil = Math.max(g.boutons + 12, g.largeur * .55);
      g.action = g.direct && !g.depart && Math.abs(x) >= seuil;
      placer(g.l, g.direct && !g.depart ? x : Math.max(-g.boutons, x), g.direct && !g.depart && (x < -g.boutons || x > 0));
      g.l.classList.toggle("ch-valide", !!g.action);
    });
    function lacher(e) {
      const g = geste;
      if (!g || g.pointeur !== e.pointerId) return;
      geste = null;
      if (!g.horizontal) return;
      const l = g.l, valide = e.type === "pointerup";
      clicIgnore = l;
      l.classList.remove("ch-touche", "ch-valide");
      if (valide && g.action) {
        placer(l, Math.sign(g.position) * g.largeur, g.action);
        l.style.setProperty("--ch-hauteur", l.offsetHeight + "px");
        l.dataset.sortie = "oui";
        ranger(g.id, "archiver");
      } else if (valide && g.position <= -Math.min(56, g.boutons / 2)) montrerActions(l);
      else placer(l, 0);
    }
    for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, lacher, { ...quitte, capture: true });
    groupes.addEventListener("lostpointercapture", e => { if (e.target === geste?.l) lacher(e); });
    window.addEventListener("blur", () => { if (geste) lacher({ pointerId: geste.pointeur }); }, quitte);
    groupes.addEventListener("click", e => {
      const l = e.target.closest(".ch-glisser");
      if (!l || !e.detail) return;
      if (l === clicIgnore || (ouverte === l && !e.target.closest(".ch-ranger"))) {
        if (l !== clicIgnore) refermer();
        e.preventDefault(); e.stopPropagation();
      }
      clicIgnore = null;
    });
    function peindreListe() {
      if (geste) return;
      const fils = S.liste.fils || [], epingles = fils.filter((f) => f.epingle), par = new Map(epingles.length ? [["*", epingles]] : []);
      fils.forEach((f) => {
        const groupe = f.groupe || f.projet || "";
        if (!f.epingle) par.set(groupe, [...(par.get(groupe) || []), f]);
      });
      const prioritaire = f => !S.cherche && etatDe(f) === "attend";
      const items = [...par].map(([p, l]) => {
        l.sort((a, b) => prioritaire(b) - prioritaire(a));
        const nom = p === "*" ? "Pinned" : nomProjet(p), tout = S.tout.has(p) || !!S.cherche || p === "*", replie = S.replis.has(p) && !S.cherche;
        const brand = window.QG_PROJECT_BRAND?.(S.liste.projets?.find(project => project.id === p)?.url);
        const enBrouillon = f => aBrouillon(String(f.id));
        const vus = l.filter((f, i) => f.id === S.fil || etatDe(f) || enBrouillon(f) || (!replie && (tout || i < PAR_PROJET)));
        if (replie) vus.sort((a, b) => enBrouillon(a) - enBrouillon(b));
        const caches = l.filter((f) => !vus.includes(f));
        return { attente: l.some(prioritaire), k: "p" + p, s: JSON.stringify([vus.map((f) => [f.id, f.titre, f.moteur, f.modele, f.voie, f.source, dire(f), f.rappel, f.archive, f.id === S.fil]), l.length, tout, replie, nom, brand]), faire: () => {
          const g = el("section", "ch-projet ui-table"), t = el("div", "ch-projet-tete"), h = el("h2"), b = el("button", "ch-plier");
          b.type = "button"; b.dataset.act = "plier"; b.dataset.projet = p; b.setAttribute("aria-expanded", String(!replie));
          b.append(icone("replier", "ch-chevron"), p === "*" ? icone("epingle") : logoProjet(p, nom, brand), el("span", "", nom));
          if (replie && caches.length) b.append(el("span", "ch-compte", String(caches.length)));
          h.append(b); t.append(h);
          if (p && p !== "*" && !groupesChat[p]?.dossier) t.append(bouton("nouvelle", "New conversation in " + nom, { ico: "plus", classe: "calme", projet: p }));
          g.append(t, ...vus.map(ligne));
          if (!replie && !S.cherche && p !== "*" && (caches.length || S.tout.has(p))) g.append(bouton("tout", "", { texte: S.tout.has(p) ? "Collapse" : compter(caches.length, ["other", "others"]), classe: "calme ch-autres", projet: p }));
          return g;
        } };
      });
      // Le tri dépend des conversations, pas de l’ouverture des catégories.
      items.sort((a, b) => b.attente - a.attente);
      if (!S.cherche && cleBrouillon() !== CALCUL_ASTRO && aBrouillon(CALCUL_ASTRO)) {
        items.unshift({ k: CALCUL_ASTRO, s: brouillon(CALCUL_ASTRO), faire: () => {
          const b = el("button", "ch-ligne"); b.type = "button"; b.dataset.act = "calcul-astro";
          b.append(el("span", "ch-nom", "Astrology calculation"), el("span", "ch-note", "Draft"));
          return b;
        } });
      }
      if (!S.neuf && !S.cherche && aBrouillon("nouvelle")) {
        const t = brouillon("nouvelle").trim().slice(0, 80) || "New conversation";
        items.unshift({ k: "brouillon", s: t, faire: () => { const b = el("button", "ch-ligne"); b.type = "button"; b.dataset.act = "nouvelle"; b.append(el("span", "ch-nom", t), el("span", "ch-note", "Draft")); return b; } });
      }
      if (!items.length) items.push({ k: "vide", s: S.cherche, faire: () => el("p", "ch-note ch-vide", S.cherche ? "No results." : S.liste.projets ? "No conversations." : "Loading…") });
      if (S.cherche && !ESPACE) items.push({ k: "partout", s: "", faire: () => bouton("partout", "", { ico: "chercher", texte: "Search all of H3 Deck", classe: "calme ch-autres" }) });
      poser(groupes, items);
      replacerListe();
      if (ouverte && !ouverte.isConnected) ouverte = null;
      if (ouverte && !ouverte.classList.contains("ch-decale")) montrerActions(ouverte);
    }

    /* ---- le fil ---- */
    const enVol = () => S.d?.messages.findLast((m) => m.role === "agent" && EN_VOL.includes(m.etat));
    const enAttente = () => { const vus = new Set((S.d?.messages || []).flatMap((m) => [m.client, ...(m.ajouts || []).map((a) => a.client)])); return file.filter((x) => (S.fil ? (x.recu || x.fil) === S.fil : S.neuf && x.neuf === S.neuf) && !vus.has(x.client)); };
    function peindreTete() {
      const f = S.d?.fil || (S.liste.fils || []).find((x) => x.id === S.fil);
      menuBtn.hidden = !S.fil;
      menu.querySelector('[data-act="epingler"] span').textContent = f?.epingle ? "Unpin" : "Pin";
      if (titre.querySelector("input")) return;
      if (S.fil || enAttente().length) {
        const t = f?.titre || enAttente()[0]?.texte.slice(0, 60) || "Conversation", p = f ? nomProjet(f.projet) + (f.telegram ? " · Telegram" : f.source ? " · " + SOURCES[f.source] : "") : (S.projet ? nomProjet(S.projet) : "Automatic project");
        if (titre.dataset.dit !== t + p) { titre.dataset.dit = t + p; titre.replaceChildren(el("h2", "", t), el("span", "ch-note", p)); }
      } else {
        const projets = [...(S.liste.projets || [])];
        if (entree === CALCUL_ASTRO && !projets.some(p => p.id === "astro")) projets.push({id: "astro", nom: "Astro"});
        const cle = JSON.stringify([S.projet, projets.map(p => [p.id, p.nom])]);
        if (titre.dataset.dit === cle) return;
        const s = el("select");
        s.setAttribute("aria-label", "Conversation project");
        s.append(new Option("Automatic project", ""));
        const recents = [...new Set((S.liste.fils || []).map((x) => x.projet))];
        const place = (id) => { const i = recents.indexOf(id); return i < 0 ? 999 : i; };
        [...projets].sort((a, b) => place(a.id) - place(b.id) || a.nom.localeCompare(b.nom, "en")).forEach((p) => { const o = new Option("", p.id), nom = nomProjet(p.id); o.append(logoProjet(p.id, nom), nom); s.append(o); });
        if (S.projet && !projets.some(p => p.id === S.projet)) s.append(new Option(S.projet.split(/[\/]/).at(-1), S.projet));
        s.value = S.projet; s.dataset.act = "projet";
        titre.dataset.dit = cle; titre.replaceChildren(s);
      }
    }
    function peindreMessages() {
      const l = S.d?.messages || [], attente = enAttente(), items = [];
      let avant = "";
      l.forEach((m, i) => {
        const j = jour(m.debut), dernier = i === l.length - 1 && !attente.length;
        if (j !== avant) { avant = j; items.push({ k: "j" + j, s: j, faire: () => el("p", "ch-jour", j) }); }
        if (m.automatique) {
          items.push({ k: m.id, s: "auto", faire: () => el("p", "ch-jour", "Resuming automatically at " + heure(m.debut)) });
          return;
        }
        if (m.role === "moi") {
          items.push({ k: m.client || m.id, s: "m" + m.etat + (m.auteur || "") + ouverts.has(m.id + ":m") + JSON.stringify([m.images, m.attachments]), faire: () => {
            const d = el("article", "ch-moi"); d.setAttribute("aria-label", m.auteur || "You"); d.append(...signature(m), bulle(m, m.id + ":m"));
            if (m.etat === "parti") d.append(el("p", "ch-note", "Sent to T3"));
            if (m.etat === "attente") {
              const g = el("div", "ch-actes"); g.append(el("span", "ch-note", "Sends when the reply finishes"), bouton("modifier", "", { texte: "Edit", classe: "calme", id: m.id }), bouton("effacer", "", { texte: "Remove", classe: "calme", id: m.id })); d.append(g);
            }
            return d;
          } });
          return;
        }
        const segs = segments(m), vol = EN_VOL.includes(m.etat);
        if (vol && !(m.question && dernier)) segs.push({ k: "vif", s: m.etat + (m.blocs || []).at(-1)?.[1].etat + (m.blocs || []).length, faire: () => vif(m) });
        else if (!vol) {
          if (m.etat === "erreur" || (dernier && m.etat === "arrete")) {
            segs.push({ k: "err", s: [dernier, m.erreur, m.reprise, m.reseau].join(), faire: () => interruption(m, dernier) });
          }
          segs.push({ k: "pied", s: [m.etat, m.fichiers, ouverts.has(m.id + ":f"), avisable(m, dernier)].join(), faire: () => pied(m, dernier) });
        }
        if (m.question && !dernier) segs.push({ k: "q", s: "", faire: () => el("p", "ch-ancienne", m.question.texte) });
        else if (dernier && (m.question || (!vol && m.suites?.length > 1))) segs.push({ k: "apres", s: JSON.stringify([m.id, m.question, m.suites]), faire: () => apres(m) });
        items.push({ k: "r" + m.id, s: segs.map((x) => x.k + x.s).join("|"), maj: (e) => poser(e, segs),
          faire: () => { const d = el("article", "ch-reponse"); d.setAttribute("aria-label", "Reply"); return d; } });
      });
      attente.forEach((x) => {
        const avance = transferts.get(x.client)?.length || 0;
        items.push({ k: x.client, s: "f" + x.panne + ouverts.has(x.client) + ":" + avance, faire: () => {
          const d = el("article", "ch-moi ch-part"); d.append(bulle(x, x.client));
          if (x.panne) { d.append(el("p", "ch-note", "Waiting to send. Retrying automatically."), bouton("reprendre", "", { texte: "Restore text", classe: "calme", client: x.client })); }
          else if (x.images.length && avance < x.images.length) d.append(el("p", "ch-note", `Photos sent: ${avance}/${x.images.length}`));
          return d;
        } });
      });
      if (!items.length && S.d) items.push({ k: "rien", s: "", faire: () => el("p", "ch-note ch-vide", "The agent has not replied here yet.") });
      if (!items.length && S.fil && !S.perdu) items.push({ k: "charge", s: "", faire: () => { const d = window.QG_SQUELETTE("fil"); d.classList.add("ch-charge"); return d; } });
      if (S.perdu) items.push({ k: "perdu", s: S.perdu, faire: () => el("p", "ch-note ch-vide", S.perdu) });
      if (!items.length && !S.fil) items.push({ k: "neuf", s: "", faire: () => { const d = el("div", "ch-accueil"); d.append(el("h2", "", "What would you like to do?"), el("p", "ch-note", "Choose a project above and start writing.")); return d; } });
      poser(messages, items);
      chargerImages(messages);
    }
    function proposee() {
      const m = S.d?.messages.at(-1), t = m?.role === "agent" && !EN_VOL.includes(m.etat) && !m.question && m.suites?.[0];
      if (!S.fil || !t || enAttente().length || champ.value || S.images.length) return "";
      if (pistes?.fil !== S.fil || pistes.id !== m.id || pistes.origine !== t) {
        const cle = JSON.stringify([S.fil, m.id, m.fin, m.suites]);
        let lot = reserves.get(cle);
        if (!lot) {
          lot = { reserve: [...(m.alternatives?.length ? m.alternatives : m.suites.slice(1))], vues: [...m.suites], requete: null };
          reserves.set(cle, lot);
          if (reserves.size > 32) reserves.delete(reserves.keys().next().value);
        }
        pistes = { fil: S.fil, id: m.id, origine: t, texte: t, lot, charge: false };
      }
      return S.ecartee !== m.id + pistes.texte ? pistes.texte : "";
    }
    function changerApproche() {
      const p = pistes;
      if (!S.offre || !p?.lot.reserve.length) return;
      p.texte = p.lot.reserve.shift();
      garderPistes();
      peindreSaisie();
    }
    function prendreProposition(texte) {
      S.prise = champ.value = texte;
      brouillon(cleBrouillon(), champ.value); grandir(); peindreSaisie();
    }
    function utiliser() { prendreProposition(S.offre); viser(); }
    function peindreSaisie() {
      const avant = S.offre;
      S.offre = proposee(); offre.hidden = !S.offre; offre.textContent = S.offre;
      autre.hidden = !S.offre || !pistes?.lot.reserve.length; autre.disabled = !!pistes?.charge;
      if (autre.getAttribute("aria-busy") !== String(autre.disabled)) {
        autre.setAttribute("aria-busy", String(autre.disabled));
        autre.replaceChildren(icone(autre.disabled ? "menu" : "autreApproche"));
        autre.title = autre.disabled ? "Preparing another approach" : "Suggest another approach";
        autre.setAttribute("aria-label", autre.title);
      }
      lecteur.hidden = !S.offre || !window.ECOUTER;
      if (avant !== S.offre) {
        lecteur.replaceChildren();
        if (!lecteur.hidden) {
          const zone = el("span");
          lecteur.append(zone);
          const texte = S.offre;
          window.ECOUTER(zone, "offre:" + S.fil + ":" + texte, () => texte, "the suggestion");
        }
      }
      saisie.toggleAttribute("data-ligne", !champ.value && !S.images.length && !S.cite && !S.offre);
      champ.setAttribute("aria-description", S.offre ? "Proposition : " + S.offre + " Press Space to use it or Escape to dismiss it." : "");
      const vol = enVol(), plein = !!champ.value.trim() || S.images.length > 0, t3 = S.d?.fil.source === "t3", ailleurs = !t3 && S.d?.fil.source;
      const voie = t3 ? "T3" : nomVoie(S.voie, moteurModele(S.modele)), nom = nomCourt(S.modele) + (NIVEAU[S.effort] ? " · " + NIVEAU[S.effort] : "");
      const dit = nom + " · " + voie;
      const reprise = messages.querySelector(".ch-continuer [data-act=continuer] span");
      if (reprise) {
        const cible = choixReprise(), modele = cible.nom || nomCourt(cible.modele);
        const texte = ["Continue" + (modele ? "with " + modele : ""), NIVEAU[cible.effort] || cible.effort].filter(Boolean).join(" · ");
        if (reprise.textContent !== texte) reprise.textContent = texte;
      }
      reglage.hidden = !S.modele || (!!S.fil && !S.d);
      if (reglage.dataset.dit !== S.modele + dit) { reglage.dataset.dit = S.modele + dit; reglage.setAttribute("aria-label", "Switch model: " + dit); reglage.title = dit; reglage.replaceChildren(logo(S.modele)); }
      if (feuille.open && choix) peindreVoies();
      stop.hidden = !vol || t3 || !Number.isInteger(vol.id); stop.disabled = vol?.etat === "arret";
      partir.hidden = !!vol && !plein; partir.disabled = !plein || importePhotos();
      champ.dataset.dit = S.offre ? "" : t3 ? "Message the agent" : ailleurs ? "Continue here" : vol ? "Add a detail" : "Message";
    }
    /* ---- le modèle et la réflexion : choisis dans la feuille, appliqués quand elle se ferme ---- */
    const NIVEAU = Object.fromEntries(EFFORTS);
    const reglageDe = (f) => ({ modele: f.modele || "", effort: f.effort || "", voie: voieSure(f.voie) });
    const choixManuels = new Map();
    function choixReprise() {
      const dernier = S.d?.messages.at(-1), secours = dernier?.secours;
      if (!secours || secours.origine !== S.modele || choixManuels.get(S.fil) === dernier.id) return reglageDe(S);
      return { ...secours, effort: NIVEAU[S.effort] ? S.effort : secours.effort };
    }
    const directPossible = () => false;
    const enCours = () => !!enVol() || !!enAttente().length;
    const external = (id) => S.liste?.modeles?.some((m) => m.id === id && m.moteur === "external");
    function peindreVoies() {
      const fixe = enCours(), libre = external(choix.modele);
      if (fixe) choix.voie = S.voie;
      if (choix.voie === "leger" && !libre) choix.voie = "direct";
      mode.hidden = !directPossible();
      titreMode.textContent = (libre ? "Harness" : "Mode") + (fixe ? " · Reply in progress" : "");
      voies.setAttribute("aria-label", libre ? "Harness" : "Mode");
      for (const b of voies.children) {
        b.disabled = fixe;
        b.hidden = b.dataset.voie === "leger" && !libre;
        const moteur = moteurModele(choix.modele);
        b.title = nomVoie(b.dataset.voie, moteur); b.setAttribute("aria-label", b.title);
        b.firstChild.dataset.logo = b.dataset.voie === "hermes" ? "hermes" : moteur === "chatgpt" ? "codex" : "claude";
        b.setAttribute("aria-pressed", String(b.dataset.voie === choix.voie));
      }
      for (const r of choixListe.querySelectorAll("[data-external]")) r.disabled = S.d?.fil.source === "t3";
    }
    const logo = (modele) => logoMoteur(moteurModele(modele));
    const nomCourt = (m) => m === DEFAUT.modele ? "Hermes" : (S.liste.modeles || []).find((x) => x.id === m)?.nom.replace("Claude ", "") || m.split(/[/:]/).pop();
    let choix = null;
    function ouvrirModeles() {
      choix = { fil: S.fil, neuf: S.neuf, ...reglageDe(S) };
      trouver.value = ""; peindreModeles(); ouvrirDialogue(feuille); choixListe.scrollTop = 0;
      (choixListe.querySelector("input:checked") || trouver).focus({ preventScroll: true });
    }
    function peindreModeles() {
      const cherche = trouver.value.trim().toLowerCase(), favoris = lire(ETOILES, FAVORIS), tous = (S.liste.modeles || []).filter((m) => ((m.id === DEFAUT.modele ? "Hermes" : m.nom) + " " + m.moteur).toLowerCase().includes(cherche));
      const ligne = (m) => {
        const l = el("div", "ch-modele"), nom = el("label"), rond = el("input"), etoile = bouton("favori", "Favorite: " + (m.id === DEFAUT.modele ? "Hermes" : m.nom), { ico: "etoile", classe: "calme", modele: m.id });
        rond.type = "radio"; rond.name = "ch-modele"; rond.value = m.id; rond.checked = m.id === choix.modele;
        const horsT3 = m.moteur === "external" && S.d?.fil.source === "t3";
        rond.toggleAttribute("data-external", m.moteur === "external");
        etoile.setAttribute("aria-pressed", String(favoris.includes(m.id)));
        const dit = el("span", "", m.id === DEFAUT.modele ? "Hermes" : m.nom); dit.append(el("span", "ch-harnais", horsT3 ? "Outside T3: new conversation" : "with " + MOTEURS.find(([id]) => id === m.moteur)[2]));
        nom.append(rond, logo(m.id), dit); if (m.id === DEFAUT.modele) nom.append(el("small", "", "Default"));
        l.append(nom, etoile);
        return l;
      };
      const parties = [["Favorites", tous.filter((m) => favoris.includes(m.id))], ...MOTEURS.map(([id, nom]) => [nom, tous.filter((m) => m.moteur === id && !favoris.includes(m.id))])].filter(([, l]) => l.length);
      choixListe.replaceChildren(...parties.flatMap(([nom, l]) => [el("h2", "", nom), ...l.map(ligne)]), ...(parties.length ? [] : [el("p", "ch-note ch-vide", S.liste.modeles?.length ? "No models found." : "Loading models…")]));
      peindreVoies();
      niveaux.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.effort === choix.effort)));
    }
    function appliquerModele() {
      const c = choix; choix = null;
      if (!c || (c.fil ? c.fil !== S.fil : c.neuf !== S.neuf)) return;
      if ((c.voie === "hermes") !== (S.voie === "hermes") && (enCours() || !directPossible())) return;
      if (c.modele === S.modele && c.effort === S.effort && c.voie === S.voie) return;
      const dernier = S.d?.messages.at(-1);
      if (dernier?.etat === "erreur" && c.modele !== S.modele) choixManuels.set(S.fil, dernier.id);
      Object.assign(S, { modele: c.modele, effort: c.effort || S.effort, voie: c.voie });
      if (S.fil) reglerFil(); else memoriserChoix(reglageDe(S));
      peindreSaisie();
    }
    function reglerFil() {
      const ou = S.fil, jeton = S.choisi = {};      // tant que le serveur n'a pas dit oui, le message emporte le choix avec lui
      post("chat_regler", { fil: ou, modele: S.modele, effort: S.effort || undefined, voie: directPossible() ? S.voie : undefined }).then((d) => {
        const f = connus.get(ou)?.fil;
        if (f) Object.assign(f, reglageDe(d.fil));
        const ligne = S.liste.fils?.find(x => x.id === ou);
        if (ligne && S.choisi === jeton) Object.assign(ligne, { voie: d.fil.voie, moteur: moteurModele(d.fil.modele) || d.fil.moteur });
      }, (e) => { if (S.fil === ou) etat.textContent = e.message; })
        .finally(() => { if (S.choisi !== jeton) return; S.choisi = false; if (S.d) Object.assign(S, reglageDe(S.d.fil)); dessiner(); });
    }
    function peindre() {
      dessinPrevu = 0;
      if (fin.signal.aborted) return;
      const lieu = S.colle ? null : repereLecture();
      peindreListe(); peindreTete(); peindreMessages(); peindreSaisie(); tenir(lieu);
      if (lieuAttendu && tenir(lieuAttendu)) {
        lieuAttendu = null;
        S.colle = false;
        haut = defile.scrollTop;
      } else if (lieuAttendu && S.d) {
        if (S.d.encore) plusAncien();
        else lieuAttendu = null;
      }
      if (S.coupe) etat.textContent = "Connection lost. Reconnecting…"; else if (etat.textContent.startsWith("Connection lost.")) etat.textContent = "";
      if (S.colle) defile.scrollTop = defile.scrollHeight;
      montrerDescendre();
    }
    function dessiner() { dessinPrevu ||= document.hidden ? setTimeout(peindre, 50) : requestAnimationFrame(peindre); }
    const auBout = () => defile.scrollHeight - defile.scrollTop - defile.clientHeight < 90;
    const montrerDescendre = () => { descendre.hidden = S.colle || auBout(); };

    /* ---- suivre en direct : une seule attente ouverte, suspendue quand la page est cachée ---- */
    function pris(d, parti) {
      const vieux = S.d?.fil.id === d.fil.id ? S.d : null, premier = d.messages[0]?.debut ?? Infinity, anciens = vieux ? vieux.messages.filter((m) => m.debut < premier) : [];
      const volait = vieux && enVol();
      if (S.fil !== d.fil.id) numeroter(d.fil.id);
      S.d = { ...d, messages: [...anciens, ...d.messages], encore: anciens.length ? vieux.encore : d.encore };
      if (!S.choisi) Object.assign(S, reglageDe(d.fil));
      connus.delete(S.fil); connus.set(S.fil, S.d); if (connus.size > 12) connus.delete(connus.keys().next().value);
      garder(DERNIER, S.fil);
      file = file.filter((x) => !(x.recu === S.fil && x.t < parti));
      const fiche = (S.liste.fils || []).find((f) => f.id === S.fil);
      const vol = enVol();
      if (fiche) {
        fiche.titre = d.fil.titre;
        if (vol && !d.messages.at(-1)?.question) Object.assign(fiche, { etat: "travaille", depuis: vol.debut });
        else if (d.messages.some((m) => m.reprise)) fiche.etat = "quota";
        else fiche.etat = d.messages.at(-1)?.etat === "erreur" ? "echec" : "";
      }
      if (proposition) {
        const m = d.messages.at(-1), voulue = proposition;
        proposition = null;
        if (d.fil.id === voulue.fil) {
          if (aBrouillon(cleBrouillon())) {
            reprendreBrouillon();
            etat.textContent = "Draft saved.";
          } else if (!d.fil.archive && !vol && m?.id === voulue.message && m.etat === "fini" && !S.cite && proposee() === voulue.texte) {
            prendreProposition(voulue.texte);
          } else {
            etat.textContent = "This suggestion is out of date.";
          }
        }
      }
      if (volait && !enVol()) { dit.textContent = "Reply ready"; relever(); }
    }
    async function suivre(signal) {
      let echecs = 0;
      relire = true;
      while (!signal.aborted) {
        if (document.hidden) { await new Promise((ok) => { document.addEventListener("visibilitychange", ok, { once: true, signal }); signal.addEventListener("abort", ok, { once: true }); }); relire = true; continue; }
        requete = new AbortController();
        const arret = () => requete.abort();
        signal.addEventListener("abort", arret, { once: true });
        try {
          if (relire) {
            if (proposition) await restaure; // Un brouillon peut n'exister que dans la copie IndexedDB.
            if (signal.aborted) return;
            const parti = Date.now();
            relire = false;
            const d = await post("chat_ouvrir", { fil: S.fil }, { signal: requete.signal });
            if (signal.aborted) return;
            pris(d, parti);
          } else {
            const d = await post("chat_attendre", { fil: S.fil, rev: S.d.rev, v: enVol()?.v ?? 0 }, { signal: requete.signal });
            if (signal.aborted) return;
            const m = d.message && S.d.messages.find((x) => x.id === d.message);
            if (d.recharger || (d.message && !m)) relire = true;
            else if (m) {
              const blocs = new Map(m.blocs || []);
              d.blocs.forEach(([r, b]) => blocs.set(r, b));
              Object.assign(m, { v: d.v, ajouts: d.ajouts, fichiers: d.fichiers, blocs: [...blocs].sort((a, b) => a[0] - b[0]) });
            }
            if (!m) { echecs = 0; if (!S.coupe) continue; }
          }
          echecs = 0; S.coupe = false;
          dessiner();
        } catch (e) {
          if (signal.aborted) return;
          if (requete.signal.aborted && document.hidden) continue;
          if (e.code === 404) { S.perdu = e.message; dessiner(); return; }
          relire = true; S.coupe = ++echecs > 1; dessiner();
          await Promise.race([pause(Math.min(10000, 800 * 1.7 ** echecs), signal), new Promise((ok) => addEventListener("online", ok, { once: true, signal }))]);
        } finally { signal.removeEventListener("abort", arret); }
      }
    }
    let ancien = null;
    async function plusAncien() {
      const signal = suivi.signal;
      if (ancien === signal || !S.d?.encore || !S.d.messages.length) return;
      ancien = signal;
      const d0 = S.d;
      try {
        const d = await post("chat_ouvrir", { fil: S.fil, avant: d0.messages[0].debut }, { signal });
        if (signal.aborted || S.d?.fil.id !== d.fil.id) return;
        const vus = new Set(S.d.messages.map((m) => m.id));
        const ajouts = d.messages.filter((m) => !vus.has(m.id));
        S.d.messages = [...ajouts, ...S.d.messages]; S.d.encore = d.encore && ajouts.length > 0;
        if (!lieuAttendu) S.colle = false;
      } catch (e) { return; /* on réessaiera en remontant */ }
      finally { if (ancien === signal) ancien = null; }
      peindre();
    }

    /* ---- écrire ---- */
    function envoyer(texte, { proposition, deja, continuer } = {}) {
      texte = texte.trim();
      const images = imagesUniques(deja || S.images);
      if (!texte && !images.length) return;
      if (!S.fil && !S.neuf) return;
      const { modele, effort } = continuer || S;
      const avecChoix = S.choisi || !S.fil || (continuer && (continuer.origine || S.liste.modeles?.some((m) => m.id === modele)));
      const x = { ...(S.fil || !entree ? {} : { brouillon: entree }), client: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10), fil: S.fil, neuf: S.fil ? null : S.neuf, projet: S.projet, voie: S.modele && directPossible() ? S.voie : undefined, ...(avecChoix ? { modele, effort: NIVEAU[effort] ? effort : undefined } : {}), texte, images, panne: false, ...(proposition ? { proposition } : {}) };
      file.push(x);
      sauverFile().then((garde) => {
        if (!garde && enAttente().includes(x)) etat.textContent = "Keep this page open while images upload.";
      });
      if (!deja) S.images = [];
      vignetter(); S.colle = true; etat.textContent = "";
      peindre(); reveil(); vider();
    }
    function arrive(x) {
      if (!S.fil && S.neuf && x.neuf === S.neuf) { numeroter(x.recu); if (x.modele !== S.modele || (x.effort || "") !== S.effort || x.voie !== S.voie) reglerFil(); garder(DERNIER, S.fil); suivi.abort(); suivi = new AbortController(); suivre(suivi.signal); }
      else if (S.fil === x.recu) { relire = true; requete?.abort(); }
      if (etat.textContent.startsWith("Keep")) etat.textContent = "";
      dessiner(); relever();
    }
    function rendre(x, pourquoi) {   // refusé : le texte revient dans le champ, jamais perdu
      if ((S.fil && x.fil === S.fil) || (!S.fil && x.neuf === S.neuf)) {
        champ.value = [x.texte, champ.value].filter(Boolean).join("\n\n"); S.images = imagesUniques([...x.images, ...S.images]); brouillon(cleBrouillon(), champ.value); vignetter(); grandir();
      } else ranger(x);
      if (pourquoi) etat.textContent = pourquoi;
      dessiner();
    }
    function grandir() { champ.toggleAttribute("data-vide", !champ.value); }
    /* Citer : la phrase sélectionnée, sinon le début de la réponse. Elle part en tête du message, en « > ». */
    let choisi = "";
    async function citer(b) {
      const cle = cleBrouillon();
      const m = S.d.messages.find((x) => String(x.id) === b.dataset.id), clair = (t) => t.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*(?:#+|[-*>])\s+/gm, "").replace(/\*\*|`+/g, "");
      const t = (choisi || clair(texteDe(m))).replace(/\s*\n\s*/g, "\n").trim();
      await lectureBrouillons;
      if (cle !== cleBrouillon() || fin.signal.aborted) return;
      S.cite = t.length > 400 ? t.slice(0, 400).trimEnd() + "…" : t;
      vignetter(); peindreSaisie(); viser();
    }
    async function citerImage() {
      const { src } = visionneuse.querySelector("img");
      visionneuse.close();
      await ajouter([await (await fetch(src)).blob()]);
      viser();
    }
    function vignetter(sauver = true) {
      if (sauver) joindre(cleBrouillon(), S.cite, S.images);
      citation.hidden = !S.cite;
      citation.replaceChildren(...(S.cite ? [el("blockquote", "ch-cite", S.cite), bouton("decrocher", "Remove quote", { ico: "fermer", classe: "calme" })] : []));
      vignettes.hidden = !S.images.length;
      vignettes.replaceChildren(...S.images.map((im, i) => { const v = el("span", "ch-vignette"); v.append(imageLocale(im, "Image " + (i + 1)), bouton("retirer", "Remove image " + (i + 1), { ico: "fermer", rang: i })); return v; }));
    }
    async function ajouter(fichiers) {
      const lot = { cle: cleBrouillon() };
      const actif = () => (S.fil || S.neuf) && lot.cle === cleBrouillon();
      const imagesDuLot = () => actif() ? S.images : joints.get(lot.cle)?.images || [];
      importsPhotos.add(lot);
      if (actif()) {
        etat.textContent = "Adding images…";
        peindreSaisie();
      }
      await lectureBrouillons;
      let souci = "", doublon = false;
      for (const f of fichiers) {
        const nom = f.name?.slice(0, 255) || "Image";
        const mime = PHOTO_MIMES.has(f.type) ? f.type : PHOTO_TYPES[f.name?.split(".").at(-1).toLowerCase()]
          || (["application/pdf", "text/plain"].includes(f.type) ? f.type : "application/octet-stream");
        if (f.size > 20 * PHOTO_BLOC) { souci = "The attachment exceeds 20 MiB."; continue; }
        if (imagesDuLot().length >= 16) { souci = "You can attach up to 16 files."; break; }
        try {
          if (!f.size) { souci = "Empty image."; continue; }
          const original = f.type === mime ? f : f.slice(0, f.size, mime);
          const empreinte = await empreintePhoto(original);
          const anciennesIdentiques = new Set();
          if (empreinte.startsWith("blocs:")) {
            for (const image of imagesDuLot()) {
              if (image.original?.size === original.size && !image.empreinte.startsWith("blocs:")
                  && await empreintePhoto(image.original) === empreinte) anciennesIdentiques.add(image);
            }
          }
          const ici = actif(), joint = joints.get(lot.cle);
          const liste = ici ? S.images : joint?.images || [];
          if (liste.some((image) => image.empreinte === empreinte || anciennesIdentiques.has(image))) { doublon = true; continue; }
          const image = { mime, original, empreinte, nom };
          if (ici) {
            S.images.push(image);
            joints.set(lot.cle, { cite: S.cite, images: [...S.images], importation:true });
          } else joindre(lot.cle, joint?.cite || "", [...liste, image]);
        } catch (e) { souci = "Unreadable image."; }
      }
      importsPhotos.delete(lot);
      if (actif()) {
        etat.textContent = souci || (doublon ? "This image is already attached." : importePhotos() ? "Adding images…" : "");
        vignetter();
      } else {
        const j = joints.get(lot.cle);
        if (j) joindre(lot.cle, j.cite, j.images);
      }
      dessiner();
    }
    async function collerImage() {
      menuImage.hidePopover();
      try {
        const lots = (await navigator.clipboard.read()).filter((x) => x.types.some((t) => t.startsWith("image/")));
        if (!lots.length) { etat.textContent = "No copied image. Use “Choose file” to attach a screenshot."; return; }
        await ajouter(await Promise.all(lots.map((x) => x.getType(x.types.find((t) => t.startsWith("image/"))))));
      } catch (e) { etat.textContent = e.name === "NotAllowedError" ? "Allow clipboard access for this site and try again." : "Could not read the clipboard."; }
    }
    function peindreDictee() {
      const e = dictee?.etape || "", ici = bouton("micro", e === "ecoute" ? "Finish dictating" : e === "rate" ? "Retry transcription" : "Dictate", { ico: e === "ecoute" ? "stop" : "micro" });
      micro.setAttribute("aria-label", ici.getAttribute("aria-label")); micro.title = ici.title; micro.replaceChildren(...ici.childNodes);
      micro.setAttribute("aria-pressed", String(e === "ecoute")); micro.disabled = e === "envoi";
      ondes.hidden = e !== "ecoute" && e !== "envoi"; ondes.dataset.etape = e;
    }
    /* La voix devenue texte rejoint la conversation où elle a commencé, même si VJ en lit une autre. */
    function recevoirDictee(ou, t, souci) {
      peindreDictee(); etat.textContent = souci;
      if (t && ou === cleBrouillon()) { champ.value = brouillon(ou); grandir(); viser(); }
      else if (t) etat.textContent = "Your dictation is waiting in the other conversation.";
      peindreSaisie();
    }
    async function dicter() {
      if (dictee) return dictee.etape === "ecoute" ? dictee.r.stop() : dictee.etape === "rate" ? envoyerDictee() : undefined;
      if (!navigator.mediaDevices || !window.MediaRecorder) { etat.textContent = "This browser cannot record audio."; return; }
      brouillon(cleBrouillon(), champ.value); etat.textContent = "";
      try { await ecouterVoix(cleBrouillon()); dit.textContent = "Listening"; } catch (e) { etat.textContent = await COMMUN.microAbsent(e); }
      peindreDictee();
    }
    function renommer() {
      const i = el("input"), f = S.d?.fil;
      if (!f) return;
      i.type = "text"; i.value = f.titre; i.maxLength = 80; i.setAttribute("aria-label", "Conversation name");
      let fini = false;
      const clore = async (garde) => {
        if (fini) return;
        fini = true;
        const t = i.value.trim();
        if (garde && t && t !== f.titre) { f.titre = t; post("chat_regler", { fil: f.id, titre: t }).then(relever, (e) => { etat.textContent = e.message; }); }
        i.remove(); titre.dataset.dit = ""; peindreTete();
      };
      i.onkeydown = (e) => { if (e.key === "Enter") clore(true); if (e.key === "Escape") clore(false); };
      i.onblur = () => clore(true);
      titre.replaceChildren(i); i.focus(); i.select();
    }
    async function regler(infos) { try { await post("chat_regler", { fil: S.fil, ...infos }); return true; } catch (e) { etat.textContent = e.message; return false; } finally { relever(); } }
    async function reprendreAttente(id, garde) {   // un message qui attend son tour : le modifier, ou le retirer
      const ou = S.fil;
      try {
        const d = await post("chat_retirer", { fil: ou, message: id });
        S.d.messages = S.d.messages.filter((m) => m.id !== id);
        if (garde) {
          const l = await Promise.all((d.images || []).map((nom) => post("media", { image: nom }, { chemin: "/media", delai: 60000 }).then((i) => ({ mime: i.mime, data: i.image }), () => null)));
          rendre({ fil: ou, texte: d.texte, images: l.filter(Boolean) }, l.includes(null) ? "An image could not be restored." : ""); viser();
        }
      } catch (e) { etat.textContent = e.message; }
      dessiner();
    }
    let ote = 0;
    async function ranger(id, action, depuisMenu = false) {
      refermer();
      const ligne = groupes.querySelector('.ch-glisser[data-glisser="' + id + '"]');
      const infos = { archive: action === "archiver", rappel: ligne?.dataset.rappel };
      const avis = el("div", "ch-annuler"); avis.setAttribute("role", "status");
      try {
        const envoi = post("chat_regler", { fil: id, ...infos });
        // Le réseau et le repli de la ligne partent ensemble.
        const repli = ligne?.dataset.sortie && ligne.getAnimations().map(a => a.finished.catch(() => {}));
        await envoi;
        if (repli) await Promise.all(repli);
        connus.delete(id);
        if (action !== "restaurer") {
          avis.append(el("span", "", "Conversation archived"),
            bouton("restaurer", "", { texte: "Cancel", id, rouvrir: depuisMenu ? "oui" : "" }));
          if (lire(DERNIER, null) === id) garder(DERNIER, null);
          if (S.fil === id && (depuisMenu || BUREAU.matches)) BUREAU.matches ? aller(null) : retour();
        }
        if (!S.cherche && action !== "restaurer") {
          S.liste = { ...S.liste, fils: S.liste.fils.filter(f => f.id !== id) };
          peindreListe();
        }
        relever();
      } catch (e) { avis.textContent = e.message; relever(); }
      if (ligne?.isConnected && ligne.dataset.sortie) { delete ligne.dataset.sortie; ligne.style.removeProperty("--ch-hauteur"); placer(ligne, 0); }
      racine.querySelector(".ch-annuler")?.remove(); clearTimeout(ote);
      if (avis.childNodes.length) { racine.append(avis); ote = setTimeout(() => avis.remove(), 8000); }
      else if (depuisMenu) aller(id);
    }
    const copier = (texte, b) => navigator.clipboard.writeText(texte).then(() => { dit.textContent = "Copied"; b.classList.add("on"); setTimeout(() => b.classList.remove("on"), 1200); }, () => { etat.textContent = "The browser blocked copying."; });

    /* ---- gestes ---- */
    const GESTES = {
      epingler: () => { menu.hidePopover(); const f = S.d?.fil; if (f) { f.epingle = !f.epingle; regler({ epingle: f.epingle }); } },
      nonlu: async () => { menu.hidePopover(); suivi.abort(); if (await regler({ lu: false })) { garder(DERNIER, null); BUREAU.matches ? aller(null) : retour(); } else { suivi = new AbortController(); suivre(suivi.signal); } },
      activite: () => { menu.hidePopover(); const f = S.d?.fil; outils.aller("carte", f?.tache ? { tache: f.tache } : { ficheProjet: f?.projet }); },
      modifier: (b) => reprendreAttente(+b.dataset.id, true), effacer: (b) => reprendreAttente(+b.dataset.id, false),
      plier: (b) => { const p = b.dataset.projet; S.replis.has(p) ? S.replis.delete(p) : S.replis.add(p); garder(REPLIS, [...S.replis]); peindreListe(); },
      partout: () => outils.chercherPartout?.(),
      retour, menu() {}, micro: dicter, image: () => { if (!lireCopie) fichier.click(); }, coller: collerImage, "choisir-image": () => { menuImage.hidePopover(); fichier.click(); }, renommer: () => { menu.hidePopover(); renommer(); }, archiver: () => { menu.hidePopover(); ranger(S.fil, "archiver", true); },
      ranger: (b) => ranger(b.dataset.id, "archiver"),
      restaurer: (b) => ranger(b.dataset.id, "restaurer", b.dataset.rouvrir === "oui"),
      nouvelle: (b) => { entree = ""; S.projet = b.dataset.projet || ""; aller(null); viser(); },
      "calcul-astro": () => { COMMUN.pousser({ chat: 1 }, adresse(CALCUL_ASTRO)); naviguer(CALCUL_ASTRO); viser(); },
      ouvrir: (b) => aller(b.dataset.id), tout: (b) => { const p = b.dataset.projet; S.tout.has(p) ? S.tout.delete(p) : S.tout.add(p); peindreListe(); },
      voie: (b) => { choix.voie = b.dataset.voie; peindreVoies(); },
      approche: changerApproche, modele: ouvrirModeles, "fermer-modeles": () => feuille.close(), effort: (b) => { choix.effort = b.dataset.effort; peindreModeles(); },
      favori: (b) => { const l = lire(ETOILES, FAVORIS), m = b.dataset.modele; garder(ETOILES, l.includes(m) ? l.filter((x) => x !== m) : [...l, m]); peindreModeles(); choixListe.querySelector(`[data-modele="${m}"]`)?.focus(); },
      annulerReprise: async (b) => {
        const fil = S.fil;
        b.disabled = true;
        try { await post("chat_stop", { fil, reprise: +b.dataset.id }); }
        catch (e) { if (S.fil === fil) etat.textContent = e.message; }
        finally { b.disabled = false; if (S.fil === fil) { relire = true; requete?.abort(); } }
      },
      stop: () => { const m = enVol(); if (!m) return; const etatAvant = m.etat; m.etat = "arret"; peindre(); post("chat_stop", { fil: S.fil }).catch((e) => { m.etat = etatAvant; etat.textContent = e.message; peindre(); }); },
      proposer: (b) => envoyer(b.textContent, { proposition: b.textContent, deja: [] }), choix: (b) => envoyer(b.textContent, { deja: [] }),
      "reponse-native": async b => {
        const fil = S.fil, ligne = b.closest("[data-question]");
        if (!ligne) return;
        const texte = ligne.querySelector('input[type="text"]')?.value.trim();
        const coches = [...ligne.querySelectorAll('input[type="checkbox"]:checked')].map(input => Number(input.value));
        const value = b.dataset.value !== undefined ? Number(b.dataset.value) : texte || coches;
        if (Array.isArray(value) && !value.length) return;
        b.disabled = true;
        try {
          await post("chat_answer", { fil, question: ligne.dataset.question, value });
          if (S.fil === fil) { relire = true; requete?.abort(); }
        } catch (e) { if (S.fil === fil) etat.textContent = e.message; }
        finally { b.disabled = false; }
      },
      avis: (b) => window.JEU.avis(b, S.fil, S.d.messages.at(-1).suites, ouvrirDialogue),
      continuer: async (b) => {
        const fil = S.fil, signal = suivi.signal;
        if (!fil || enAttente().length || enVol() || b.disabled) return;
        const cible = choixReprise();
        b.disabled = true;
        try {
          // Le QG a pu reprendre ce fil pendant que la page dormait.
          const d = await post("chat_ouvrir", { fil }, { signal });
          if (signal.aborted || S.fil !== fil || enAttente().length || enVol()) return;
          const m = d.messages.at(-1);
          if (String(m?.id) !== b.dataset.id || !["erreur", "arrete"].includes(m.etat) ||
              (cible.origine && m.secours?.modele !== cible.modele) || choixReprise().modele !== cible.modele) {
            relire = true; requete?.abort(); return;
          }
          envoyer("Continue where you stopped. Check what is already done to avoid repeating work.", { deja: [], continuer: cible });
        } catch (e) { if (!signal.aborted) etat.textContent = e.message; }
        finally { b.disabled = false; }
      },
      reprendre: (b) => { const x = file.find((y) => y.client === b.dataset.client && !y.recu); if (!x) return; oublierTransferts(x); file = file.filter((y) => y !== x); sauverFile(); rendre(x); },
      joint: ouvrirJoint, citer, "citer-image": citerImage, decrocher: () => { S.cite = ""; vignetter(); peindreSaisie(); },
      retirer: (b) => { S.images.splice(+b.dataset.rang, 1); vignetter(); peindreSaisie(); },
      copier: (b) => { const m = S.d.messages.find((x) => String(x.id) === b.dataset.id); if (m) copier(texteDe(m), b); }, "copier-code": (b) => copier(b.closest(".ch-code").querySelector("code").textContent, b),
      long: (b) => { const c = b.dataset.cle; ouverts.has(c) ? ouverts.delete(c) : ouverts.add(c); S.colle = false; peindre(); },
      descendre: () => { S.colle = true; defile.scrollTo({ top: defile.scrollHeight, behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" }); descendre.hidden = true; },
      "fermer-image": () => visionneuse.close(),
      "telecharger-image": (b) => telechargerPhoto(b, photoOuverte),
    };
    racine.addEventListener("click", (e) => {
      if (e.target === visionneuse || e.target === feuille) return e.target.close();
      const b = e.target.closest("[data-act]");
      if (!b || b.nodeName === "SELECT") return;
      if (b.matches(".ch-image")) {
        const i = b.querySelector("img");
        if (i.complete && !i.naturalWidth && i.src.startsWith("blob:")) {
          telechargerPhoto(b, i);
        } else if (i.src && !history.state?.dialogue) {
          photoOuverte.src = i.src;
          photoOuverte.alt = i.alt;
          photoOuverte.dataset.nom = i.dataset.nom || ""; photoOuverte.dataset.fichier = i.dataset.fichier || "";
          citerPhoto.hidden = sauverPhoto.hidden = !i.dataset.nom;
          ouvrirDialogue(visionneuse);
        }
        return;
      }
      GESTES[b.dataset.act]?.(b);
    });
    /* Toucher « Citer » efface la sélection avant le clic : elle se retient à l'appui. */
    messages.addEventListener("pointerdown", (e) => { const s = getSelection(), r = e.target.closest("[data-act=citer]")?.closest(".ch-reponse"); choisi = r && r.contains(s.anchorNode) && r.contains(s.focusNode) ? s.toString() : ""; });
    racine.addEventListener("toggle", (e) => {
      const c = e.target.dataset?.pli;
      if (!c || e.target.open === ouverts.has(c)) return;
      e.target.open ? ouverts.add(c) : ouverts.delete(c);
      if (e.target.open) S.colle = false;
      peindre();
    }, true);
    titre.addEventListener("change", (e) => { if (e.target.nodeName === "SELECT") S.projet = e.target.value; });
    feuille.addEventListener("close", appliquerModele); trouver.addEventListener("input", peindreModeles);
    choixListe.addEventListener("change", (e) => { choix.modele = e.target.value; peindreVoies(); });
    saisie.addEventListener("submit", (e) => { e.preventDefault(); if (importePhotos()) return; let t = champ.value; if (!t.trim() && !S.images.length) return; if (S.cite) t = S.cite.replace(/^/gm, "> ") + "\n\n" + t.trim(); if (t.length > LONG_MAX) { etat.textContent = "Message too long. The limit is 30,000 characters."; return; } champ.value = ""; S.cite = ""; brouillon(cleBrouillon(), ""); grandir(); envoyer(t, { proposition: S.prise }); S.prise = ""; });
    champ.addEventListener("input", () => { if (S.offre && champ.value === " ") return utiliser(); grandir(); brouillon(cleBrouillon(), champ.value); peindreSaisie(); });
    rang.addEventListener("mousedown", (e) => e.preventDefault());   // toucher un bouton ne ferme pas le clavier
    champ.addEventListener("keydown", (e) => { if (e.key === "Escape" && S.offre) { e.stopPropagation(); S.ecartee = S.d.messages.at(-1).id + S.offre; peindreSaisie(); } });
    champ.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !DOIGT.matches) { e.preventDefault(); saisie.requestSubmit(); } });
    champ.addEventListener("paste", (e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); ajouter(f); } });
    champ.addEventListener("beforeinput", (e) => {   // du texte brut, jamais la mise en forme d'une autre page
      if (e.inputType.startsWith("format")) return e.preventDefault();
      if (e.inputType === "insertParagraph") { e.preventDefault(); document.execCommand("insertLineBreak"); return; }   // un paragraphe compterait double à la lecture
      const t = /^insertFrom(Paste|Drop)$/.test(e.inputType) && e.dataTransfer?.getData("text/plain");
      if (!t) return;
      e.preventDefault();
      /* shortcut: annuler (Ctrl+Z) reprend un collage ligne par ligne ; à grouper si cela gêne. */
      t.replace(/[\r\n]+$/, "").split(/\r?\n/).forEach((l, i) => { if (i) document.execCommand("insertLineBreak"); if (l) document.execCommand("insertText", false, l); });
    });
    fil.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); });
    fil.addEventListener("drop", (e) => { if (e.dataTransfer.files.length) { e.preventDefault(); ajouter([...e.dataTransfer.files]); } });
    fichier.addEventListener("change", () => { ajouter([...fichier.files]); fichier.value = ""; });
    menu.addEventListener("beforetoggle", (e) => { if (e.newState === "open") menu.style.insetBlockStart = menuBtn.getBoundingClientRect().bottom + 5 + "px"; });
    menuImage.addEventListener("beforetoggle", (e) => { if (e.newState === "open") { const r = imageBtn.getBoundingClientRect(); menuImage.style.inset = `auto auto ${innerHeight - r.top + 5}px ${r.left}px`; } });
    let haut = 0, sauverLieu;
    defile.addEventListener("scroll", () => {
      /* Un glissement vers le haut décolle, même lent, même à deux doigts du bas ; un fil raccourci laisse au ras du bas et ne décolle pas. */
      const ici = defile.scrollTop, bas = defile.scrollHeight - ici - defile.clientHeight < 3;
      if (ici < haut - 2 && !bas) { S.colle = false; haut = ici; } else if (bas || ici > haut) { if (auBout()) S.colle = true; haut = ici; }
      montrerDescendre();
      clearTimeout(sauverLieu); sauverLieu = setTimeout(quitterFil, 250);
      if (defile.scrollTop < 400) plusAncien();
    }, { passive: true });
    const taille = new ResizeObserver(() => { fil.style.setProperty("--ch-titre", tete.offsetHeight + "px"); fil.style.setProperty("--ch-pied", bas.offsetHeight + "px"); if (S.colle) defile.scrollTop = defile.scrollHeight; montrerDescendre(); });
    [messages, defile, tete, bas].forEach((e) => taille.observe(e));
    /* Le clavier du téléphone réduit la zone visible sans redimensionner la page. */
    const vue = window.visualViewport, nav = document.getElementById("rb-onglets"), caler = () => { if (vue.scale > 1.01) return; const clavier = innerHeight - vue.height > 120; racine.style.setProperty("--ch-plan", clavier ? 10 : 4); racine.style.setProperty("--ch-nav", (clavier ? 0 : nav ? nav.offsetHeight + (parseFloat(getComputedStyle(nav).bottom) || 0) : 0) + "px"); racine.style.setProperty("--ch-haut", vue.offsetTop + "px"); racine.style.setProperty("--ch-long", vue.height + "px"); };
    if (vue) { vue.addEventListener("resize", caler, quitte); vue.addEventListener("scroll", caler, quitte); caler(); }
    function memoriser() { quitterFil(); memoriserListe(); }
    addEventListener("pagehide", memoriser, quitte);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { memoriser(); requete?.abort(); }
      else { relever(); reveil(); anticiper(); }
    }, quitte);
    minuteries.push(setInterval(() => { if (!document.hidden && (BUREAU.matches || racine.dataset.ecran === "liste")) relever(); }, 10000),
      setInterval(() => { if (!document.hidden) messages.querySelectorAll(".ch-duree").forEach((t) => { t.textContent = duree(Date.now() / 1000 - t.dataset.debut); }); }, 1000));
    V.demonter = () => { memoriser(); clearTimeout(frappe); clearTimeout(sauverLieu); fin.abort(); suivi.abort(); libererPhotos(); minuteries.forEach(clearInterval); taille.disconnect(); document.body.classList.remove("chat-plein"); delete document.body.dataset.chat; V = null; };

    programmer(0);
    /* ---- par où l'on entre ---- */
    /* Au téléphone, la page s’ouvre sur la liste ; sur grand écran, la liste est déjà à côté : on rouvre la dernière conversation. */
    const dernier = lire(DERNIER, null);
    if (conversation && !BUREAU.matches) COMMUN.parentDirect(adresse(), { chat: 1 });
    if (conversation) naviguer(conversation);
    else if (!BUREAU.matches) lister();
    else if (dernier) { COMMUN.remplacer(adresse(dernier)); entrer(dernier); }
    else entrer(null, "n" + Date.now());
    if (conversation || BUREAU.matches) relever();
    vider();
  }
  window.VUES = window.VUES || {};
  window.VUES.lanceur = window.VUES.conversations = { ETATS: DITS, COPIE, attente, preparer() { if (!BR.lire(COPIE).fils) listeCommune().catch(() => {}); }, monter, position: () => V?.position() ?? null, reprendre: (repere) => { reprise = repere; }, demonter: () => V?.demonter(), maj() {}, naviguer: (id) => monter.naviguer?.(id), retour: () => monter.retour?.(), filtrer: (q) => monter.filtrer?.(q) };
})();
