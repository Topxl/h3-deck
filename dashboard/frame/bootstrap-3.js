/* Avant le premier rendu : la bonne page, la barre définitive et un squelette. app-os.js prend la suite avec les mêmes fonctions. */
(() => {
  const corps = document.body, nav = document.getElementById("rb-onglets"), main = document.getElementById("rb-vue");
  const menu = document.getElementById("rb-menu"), menuPanneau = document.getElementById("rb-menu-panneau"), perso = document.getElementById("rb-perso");
  const boutons = [...nav.children], par = (v) => boutons.find((b) => b.dataset.vue === v);
  /* Trois pages dans la barre. Le reste suit au bureau ; au téléphone il se range dans le menu du creeper, avec les réglages de la page. */
  window.QG_NAV = () => {
    const bureau = matchMedia("(min-width:1100px)").matches;
    nav.append(...(bureau ? ["carte", "lanceur", "conso"] : ["lanceur", "carte", "conso"]).map(par));
    if (bureau) { nav.append(...["taches", "configuration", "sante"].map(par)); nav.before(perso); }
    else menuPanneau.append(...["sante", "taches", "configuration"].map(par), perso);
    (bureau ? nav : menuPanneau).append(...document.querySelectorAll(".rb-compte"));
  };
  /* le menu porte le visage et la pastille du bouton Santé */
  window.QG_VISAGE = () => {};
  const t = (l, c = "") => '<i class="sq ' + c + '" data-l="' + l + '"></i>';
  const fois = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join("");
  const pan = (...x) => '<div class="sq-pan">' + x.join("") + "</div>";
  const rang = (...x) => '<div class="sq-rang">' + x.join("") + "</div>";
  const barre = rang(t("89px", "sq-btn"), t("55px"), t("89px"));
  const mesure = () => pan(rang(t("34%"), t("34px")), t("55%", "sq-fin"));
  const ligne = (i) => '<div class="sq-ligne">' + t(["55%", "72%", "44%", "63%"][i % 4]) + t("34%", "sq-fin") + "</div>";
  const fil = '<div class="sq-fil">' + t("63%", "sq-bulle") + fois(2, () => '<div class="sq-reponse">' + t("var(--f34)", "sq-rond") + "<div>" + t("55%") + t("92%") + t("76%") + "</div></div>") + "</div>";
  /* le haut de Suivi : les vraies balises, donc la vraie taille ; vues/corps.js reprend les mêmes pièces en attendant le bracelet */
  const segments = (n, c, f) => '<div class="ui-barre ui-segments part' + c + '">' + fois(n, () => '<span class="ui-btn">' + f + "</span>") + "</div>";
  const lecture = '<div class="co-barre">' + t("44%") + "</div>";
  const efforts = '<div class="co-efforts"><b>' + t("44px", "sq-texte") + "</b>" + t("144px", "sq-texte") + "</div>";
  const jour = '<h2>' + t("55%", "sq-texte") + '</h2><div class="co-choix">' + segments(4, " co-chiffres", '<span class="co-nom">' + t("44px", "sq-texte") + "</span><b>" + t("34px", "sq-texte") + "</b>") + segments(3, "", t("44px", "sq-texte")) + "</div>" + lecture + t("100%", "co-dessin") + efforts;
  const FORMES = {
    "corps-jour": jour,
    sante: '<div class="sq-trois"><div class="sq-haut">' + pan(t("144px"), t("63%"), rang(t("110px", "sq-btn"), t("110px", "sq-btn"))) + '</div><div class="sq-pan sq-heros">' + t("55px", "sq-corps")
      + "<div>" + t("89px") + t("76px", "sq-chiffre") + t("100%", "sq-fin") + '</div></div><div class="sq-col">' + fois(4, mesure) + '</div><div class="sq-col">' + fois(5, mesure) + "</div></div>",
    carte: barre + '<div class="sq-carte">' + t("149px", "sq-centre") + '<div class="sq-tuiles">' + fois(4, () => pan(rang(t("var(--f34)", "sq-rond"), t("55%")))) + '</div><div class="sq-deux">' + fois(4, () => pan(t("76px", "sq-fin"), t("72%"))) + "</div></div>",
    conso: '<div class="us-page"><div class="us-rail us-principal"><section class="rb-pan us-carte us-quotas">'
      + '<div class="us-quota-tete">' + t("55%") + t("100%", "sq-btn") + '</div>' + ligne(0) + t("100%", "sq-graphe") + '</section>'
      + '<div class="co-zone"><section class="rb-pan us-carte co-jour">'
      + jour + '</section></div></div></div>',
    temps: '<div class="pj-duo"><div class="ac-zone rb-pan">' + t("100%", "sq-btn") + '<div class="sq-ligne">' + t("55%") + t("44%", "sq-chiffre") + "</div>" + t("100%", "sq-graphe") + fois(6, () => '<div class="sq-cat">' + rang(t("55%"), t("var(--f34)")) + "</div>") + "</div>"
      + '<div class="pj-timeline rb-pan">' + rang(t("34%"), t("89px")) + fois(6, ligne) + "</div></div>",
    lanceur: '<div class="sq-chat"><div class="sq-fils">' + t("100%", "sq-btn") + fois(9, ligne) + "</div>" + fil + "</div>",
    fil,
    liste: barre + '<div class="sq-pan">' + fois(9, ligne) + "</div>",
  };
  FORMES.conversations = FORMES.lanceur;
  window.QG_SQ_CORPS = (nom) => {
    const s = document.createElement("template");
    s.innerHTML = FORMES["corps-" + nom];
    s.content.querySelectorAll("[data-l]").forEach((i) => { i.style.inlineSize = i.dataset.l; });
    for (const e of s.content.children) e.setAttribute("aria-hidden", "true");
    return s.content;
  };
  window.QG_SQUELETTE = (nom) => {
    const s = document.createElement("div");
    s.className = "sq-page sq-" + nom;
    s.innerHTML = "<p class=\"ui-lu\" role=\"status\">Loading…</p><div class=\"sq-corps-page\" aria-hidden=\"true\">" + (FORMES[nom] || FORMES.liste) + "</div>";
    s.querySelectorAll("[data-l]").forEach((i) => { i.style.inlineSize = i.dataset.l; });
    return s;
  };

  /* Même règle que vueDepart() (app-os.js), réduite à l'écran à dessiner. */
  const hash = location.hash.slice(1), chemin = location.pathname.split("/")[1];
  const CHEMINS = { chat: "lanceur", qg: "lanceur", agents: "carte", activite: "carte", usage: "conso", hermes: "configuration", ensemble: "carte", taches: "taches" };
  const ANCRES = { skills: "skills", lanceur: "lanceur", conversations: "lanceur", agents: "carte", carte: "carte", conso: "conso", accueil: "carte", sante: "sante" };
  let vue = hash.split("/")[0];
  if (location.hostname.startsWith("qg."))
    vue = ANCRES[hash] === "skills" ? "skills" : ["agents", "carte/suivi", "savoir", "carte/savoir"].includes(hash) ? "carte" : chemin === "stack" && hash ? ANCRES[hash] || "lanceur" : CHEMINS[chemin];
  else vue = { conversations: "lanceur", agents: "carte", savoir: "carte", hermes: "configuration", routines: "conso", accueil: "carte" }[vue] || vue;
  if (hash === "prospection") location.replace("/emails");
  vue ||= "lanceur";
  corps.dataset.vue = vue;
  if (vue === "lanceur") corps.classList.add("chat-plein");
  window.QG_NAV();
  par(vue)?.setAttribute("aria-current", "page");
  try { /* le dernier visage connu, au lieu du cœur */
    const visage = JSON.parse(localStorage.getItem("qg.sante.visage"));
    const dessiner = ([nom, attributs, enfants]) => {
      const n = document.createElementNS("http://www.w3.org/2000/svg", nom);
      attributs.forEach(([k, v]) => k !== "xmlns" && n.setAttribute(k, v));
      n.append(...enfants.map(dessiner));
      return n;
    };
    if (visage) { par("sante").querySelector("svg").replaceWith(dessiner(visage.svg)); par("sante").dataset.niv = visage.niv; corps.classList.toggle("sq-calme", !!visage.calme); }
  } catch (e) { /* stockage fermé : le cœur reste */ }
  window.QG_VISAGE();
  main.setAttribute("aria-busy", "true");
  main.append(window.QG_SQUELETTE(vue));
  /* le relevé part pendant que le script se télécharge */
  window.QG_LIRE = () => { /* 30 s pour répondre ; un téléchargement lent, lui, va au bout */
    const arret = new AbortController(), minuteur = setTimeout(() => arret.abort(new DOMException("", "TimeoutError")), 30000);
    return fetch(corps.dataset.source || "/api/stack", { credentials: "same-origin", cache: "no-store", signal: arret.signal }).finally(() => clearTimeout(minuteur));
  };
  window.QG_RELEVE = window.QG_LIRE();
  window.QG_RELEVE.catch(() => { /* traité par charger() */ });
})();
