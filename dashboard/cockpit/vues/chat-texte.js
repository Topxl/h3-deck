/* Le texte d'un message mis en page : titres, listes imbriquées, tableaux, citations, code, liens, images du QG.
   Tout passe par des nœuds texte, jamais par du HTML. Un texte encore en train d'arriver s'affiche sans casser. */
window.CHAT_TEXTE = (function () {
  "use strict";
  const ITEM = /^(\s*)(?:[-*+•]|(\d{1,4})[.)])\s+(.*)$/, TITRE = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*$/, TRAIT = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
  const CLOTURE = /^\s*(`{3,}|~{3,})\s*([\w+.#-]*).*$/, SEPARE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
  const IMAGE = /^img_[0-9a-f]{6,40}\.(?:jpe?g|png|webp|gif|avif|bmp|tiff|heic|heif)$/;
  const JOINT = /^[0-9a-f]{24}\.[a-z0-9]{2,5}$/, SON = /\.(?:mp3|m4a|aac|wav|og[ga]|opus|flac|webm)$/, FILM = /\.(?:mp4|mov)$/;
  /* Dans l'ordre : code, image, lien, adresse nue, gras, barré, italique. */
  const LIGNE = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\x21\[([^\]\n]*)\]\(([^)\s]+)\)|\[((?:[^[\]\n]|\[[^\]\n]*\])+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"]*")?\)|(https?:\/\/[^\s<>\"'\x60]+)|\*\*(?=\S)([\s\S]*?\S)\*\*|~~(?=\S)([\s\S]*?\S)~~|(?<![\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])|(?<![\w_])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w_])/;
  const { el } = window.COMMUN;

  function lien(adresse, dedans) {
    if (!/^(?:https?:\/\/|mailto:|\/(?:chat|activite|usage|taches|sante|hermes)\b)/i.test(adresse)) return dedans;
    const a = el("a");
    a.href = adresse; a.append(...dedans);
    if (!adresse.startsWith("/")) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
    return [a];
  }
  function ligne(texte) {
    const sortie = [];
    let m;
    while (texte && (m = LIGNE.exec(texte))) {
      if (m.index) sortie.push(texte.slice(0, m.index));
      let long = m[0].length;
      if (m[1]) sortie.push(el("code", "", m[2].trim() || m[2]));
      else if (m[4] !== undefined) sortie.push(...(IMAGE.test(m[4]) ? [image(m[4], m[3])] : JOINT.test(m[4]) ? [joint(m[4], m[3])] : lien(m[4], [m[3] || "Image"])));
      else if (m[6] !== undefined) sortie.push(...lien(m[6], ligne(m[5])));
      else if (m[7]) {
        let u = m[7].replace(/[.,;:!?*]+$/, "");
        if (u.endsWith(")") && !u.includes("(")) u = u.slice(0, -1);
        long = u.length;
        sortie.push(...lien(u, [u.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, "")]));
      } else {
        const e = el(m[8] ? "strong" : m[9] ? "s" : "em");
        e.append(...ligne(m[8] || m[9] || m[10] || m[11]));
        sortie.push(e);
      }
      texte = texte.slice(m.index + long);
    }
    if (texte) sortie.push(texte);
    return sortie;
  }
  function lignes(textes) {   // un retour à la ligne écrit reste un retour à la ligne
    return textes.flatMap((t, i) => [...(i ? [el("br")] : []), ...ligne(t.replace(/\s+$/, ""))]);
  }
  function image(nom, dit) {
    const b = el("button", "ch-image"), i = el("img");
    b.type = "button"; b.dataset.act = "image"; b.dataset.nom = nom;
    i.alt = dit || "Image"; i.dataset.nom = nom;
    i.addEventListener("error", () => {
      if (i.src.startsWith("blob:")) b.title = "Download original";
    });
    b.append(i);
    return b;
  }
  function joint(nom, dit) {   // un son ou une vidéo se lit sur place, le reste se télécharge
    const film = FILM.test(nom);
    if (!film && !SON.test(nom)) {
      const b = el("button", "ui-btn ch-joint", dit);
      b.type = "button"; b.dataset.act = "joint"; b.dataset.nom = nom; b.title = "Open " + dit;
      return b;
    }
    const boite = el("span", "ch-son"), a = el(film ? "video" : "audio");
    a.controls = true; a.dataset.nom = nom; a.setAttribute("aria-label", dit); if (film) a.playsInline = true;
    a.addEventListener("play", () => window.dispatchEvent(new CustomEvent("qg-lecture", { detail: a })));
    boite.append(el("span", "ch-note", dit), a);
    return boite;
  }
  window.addEventListener("qg-lecture", (e) => document.querySelectorAll(".ch-son > :is(audio, video)").forEach((a) => { if (a !== e.detail) a.pause(); }));
  function code(langue, texte) {
    const boite = el("div", "ch-code"), tete = el("div", "ch-code-tete"), copier = el("button", "ui-btn calme", "Copy"), pre = el("pre");
    copier.type = "button"; copier.dataset.act = "copier-code";
    pre.tabIndex = 0;
    pre.append(el("code", "", texte));
    tete.append(el("span", "", langue), copier);
    boite.append(tete, pre);
    return boite;
  }
  const cases = (l) => l.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
  function tableau(tete, sens, rangs) {
    const boite = el("div", "ch-tableau"), t = el("table"), haut = el("thead"), corps = el("tbody");
    const rang = (l, genre) => {
      const tr = el("tr");
      cases(tete).forEach((_, i) => {
        const c = el(genre), s = sens[i] || "";
        c.append(...ligne(l[i] || ""));
        if (/^:?-+:$/.test(s)) c.className = s[0] === ":" ? "ch-milieu" : "ch-droite";
        tr.append(c);
      });
      return tr;
    };
    haut.append(rang(cases(tete), "th"));
    corps.append(...rangs.map((r) => rang(cases(r), "td")));
    t.append(haut, corps); boite.append(t); boite.tabIndex = 0;
    return boite;
  }
  const debute = (l, suivante) => CLOTURE.test(l) || TITRE.test(l) || TRAIT.test(l) || ITEM.test(l) || /^\s{0,3}>/.test(l) || (l.includes("|") && suivante !== undefined && suivante.includes("-") && SEPARE.test(suivante));

  function blocs(L, serre) {
    const sortie = [];
    for (let i = 0; i < L.length;) {
      const l = L[i];
      let m;
      if (!l.trim()) { i++; continue; }
      if ((m = CLOTURE.exec(l))) {
        const marge = l.match(/^\s*/)[0].length, fin = new RegExp("^\\s*" + m[1][0] + "{" + m[1].length + ",}\\s*$"), dedans = [];
        for (i++; i < L.length && !fin.test(L[i]); i++) dedans.push(L[i].slice(Math.min(marge, L[i].match(/^\s*/)[0].length)));
        i++;
        sortie.push(code(m[2], dedans.join("\n")));
      } else if ((m = TITRE.exec(l))) {
        const t = el("h" + Math.min(6, m[1].length + 2)); t.append(...ligne(m[2])); sortie.push(t); i++;
      } else if (TRAIT.test(l)) { sortie.push(el("hr")); i++; }
      else if (/^\s{0,3}>/.test(l)) {
        const q = el("blockquote"), dedans = [];
        for (; i < L.length && /^\s{0,3}>/.test(L[i]); i++) dedans.push(L[i].replace(/^\s{0,3}> ?/, ""));
        q.append(...blocs(dedans)); sortie.push(q);
      } else if ((m = ITEM.exec(l))) {
        const base = m[1].length, compte = m[2] !== undefined, liste = el(compte ? "ol" : "ul"), items = [];
        if (compte && +m[2] !== 1) liste.start = +m[2];
        for (; i < L.length; i++) {
          const n = ITEM.exec(L[i]);
          if (n && !TRAIT.test(L[i]) && n[1].length <= base + 1) {
            if ((n[2] !== undefined) !== compte || n[1].length < base) break;
            items.push([n[3]]);
          } else if (!L[i].trim()) {
            const apres = L[i + 1];   // une ligne vide ne ferme la liste que si la suite n'en fait pas partie
            if (apres === undefined || !(ITEM.test(apres) || (apres.trim() && /^\s{2,}/.test(apres) && apres.match(/^\s*/)[0].length > base))) break;
            items.at(-1).push("");
          } else if (/^\s*/.exec(L[i])[0].length > base || (!debute(L[i], L[i + 1]) && L[i - 1]?.trim())) items.at(-1).push(L[i]);
          else break;
        }
        for (const [brute, ...reste] of items) {
          const coche = /^\[([ xX])\]\s+/.exec(brute), premiere = coche ? brute.slice(coche[0].length) : brute;
          const li = el("li", !coche ? "" : coche[1] === " " ? "ch-reste" : "ch-fait"), marge = Math.min(...reste.filter((x) => x.trim()).map((x) => x.match(/^\s*/)[0].length), 99);
          li.append(...blocs([premiere, ...reste.map((x) => x.slice(marge === 99 ? 0 : marge))], true));
          liste.append(li);
        }
        sortie.push(liste);
      } else if (l.includes("|") && L[i + 1]?.includes("-") && SEPARE.test(L[i + 1]) && cases(L[i + 1]).length === cases(l).length) {
        const sens = cases(L[i + 1]), rangs = [];
        for (i += 2; i < L.length && L[i].trim() && L[i].includes("|"); i++) rangs.push(L[i]);
        sortie.push(tableau(l, sens, rangs));
      } else {
        const dedans = [l];
        for (i++; i < L.length && L[i].trim() && !debute(L[i], L[i + 1]); i++) dedans.push(L[i]);
        if (serre && !sortie.length) sortie.push(...lignes(dedans.map((x) => x.trim())));
        else { const p = el("p"); p.append(...lignes(dedans.map((x) => x.trim()))); sortie.push(p); }
      }
    }
    return sortie;
  }
  const rendre = (texte) => { const f = document.createDocumentFragment(); f.append(...blocs(String(texte || "").replace(/\r/g, "").split("\n"))); return f; };
  rendre.image = image;
  return rendre;
})();
