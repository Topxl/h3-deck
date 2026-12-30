/* Configuration : une seule page, seulement ce que VJ peut changer. Chaque choix s'enregistre aussitôt, le serveur garde le contrat fermé. */
window.VUES.configuration = (function () {
  "use strict";
  const { el } = window.COMMUN;
  const modele = m => m === "auto" ? "Automatic" : m ? m.replace(/^gpt-([\d.]+)-(astra|sol|luna|terra)$/, (_, v, n) => n[0].toUpperCase() + n.slice(1) + " " + v)
    .replace(/^claude-(\w+)-(\d+)-(\d+)(@ami)?$/, (_, f, a, b, ami) => f[0].toUpperCase() + f.slice(1) + " " + a + "." + b + (ami ? " · Ami" : ""))
    .replace(/^(glm|deepseek)-v?([\d.]+)-flash-abliterated$/, (_, f, v) => (f === "glm" ? "GLM " : "DeepSeek ") + v + " Flash") : "Not measured";
  const EFFORTS = { low: "low effort", medium: "medium effort", high: "high effort" };
  const note = (s) => el("span", "ui-precision", s);
  async function poster(route, corps) {
    const r = await fetch(route, { method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
    if (!r.ok) throw Error("HTTP " + r.status);
    return r.json();
  }
  const appel = async (verbe, params) => { const d = await poster("/api/cockpit/parler", { action: "configuration_" + verbe, ...params }); if (!d.ok) throw Error(d.raison || verbe); return d; };
  function carte(titre) {
    const c = el("section", "ui-table"); c.dataset.bloc = titre; c.append(el("h2", "ui-table-titre", titre)); return c;
  }
  let numero = 0;
  /* Un nom, son aide, une liste. lire() rend { valeur, choix: [[valeur, nom]] }, ecrire() la même chose une fois enregistré. */
  function choix(nom, aide, lire, ecrire) {
    const l = el("label", "ui-choix"), t = el("span"), n = note(aide), s = el("select");
    n.setAttribute("role", "status"); n.hidden = !aide; n.id = "conf-aide-" + ++numero;
    s.setAttribute("aria-label", nom); s.setAttribute("aria-describedby", n.id);
    t.append(el("span", "", nom), n); l.append(t, s); s.disabled = true;
    const dire = (texte, ecart) => { n.textContent = texte; n.hidden = !texte; n.classList.toggle("ui-ecart", !!ecart); };
    let pose = "";
    const peindre = d => {
      s.replaceChildren(...d.choix.map(([v, texte]) => new Option(texte, v))); s.value = pose = d.valeur; s.disabled = false;
    };
    let ecriture, tour = 0, tenue = false;
    const rendre = () => { if (document.activeElement === document.body) s.focus({ preventScroll: true }); }; // désactivée, elle l'avait perdu
    async function enregistrer() {
      s.disabled = true; dire("Saving…");
      try { const d = await ecrire(s.value, pose); peindre(d); dire(d.dit); return true; }
      catch (_) { // l'état a pu changer ailleurs, ou s'écrire sans réponse : on relit avant de conclure
        try { peindre(await lire()); dire("Could not confirm. Check the displayed selection.", true); }
        catch (_) { s.value = pose; dire("Setting unavailable. Reload the page.", true); }
      }
    }
    s.onchange = async () => { ecriture = enregistrer(); const reussi = await ecriture; rendre(); if (reussi) l.apres?.(); };
    // Fermée tant que sa valeur est peut-être ancienne : aucun choix ne part d'une valeur fausse.
    l.fermer = () => { tenue ||= document.activeElement === s; s.disabled = true; };
    // Une écriture en cours finit d'abord, seule la dernière lecture compte, une lecture manquée se retente une fois.
    l.charger = async () => {
      const mien = ++tour;
      await ecriture; l.fermer();
      try {
        const d = await lire().catch(() => new Promise(f => setTimeout(f, 800)).then(lire));
        if (mien !== tour) return;
        peindre(d); dire(aide); if (tenue) rendre(); tenue = false;
      } catch (_) { if (mien === tour) dire("Setting unavailable. Reload the page.", true); }
    };
    return l;
  }
  /* Un modèle : le serveur vérifie, compare puis écrit ; un accord ne sert qu'une fois. */
  function choixModele(ref, nom, aide, herite, dit) {
    const texte = v => {
      const [, m, effort] = v.split(" · ");
      return v === "Choix individuels" ? "Individual settings" : v.startsWith("Hériter : ") ? herite : modele(m || v).replace(/ · Ami$/, "") + (effort ? ", " + EFFORTS[effort] : "");
    };
    // Modèle enregistré et plan différents : rien de coché, n'importe quel choix les remet d'accord.
    const vue = d => ({ valeur: d.aligner ? "" : d.actuel, choix: d.choix.map(v => [v, texte(v)]) });
    const lire = () => appel("ouvrir", { ref });
    return choix(nom, aide, () => lire().then(vue), async (valeur, avant) => {
      const d = await lire();
      // « Hériter : … » cite le modèle principal du moment : c'est le même choix quand celui-ci change.
      const frais = v => v.startsWith("Hériter : ") ? d.choix.find(x => x.startsWith("Hériter : ")) || v : v;
      if (vue(d).valeur !== frais(avant)) throw Error("changed elsewhere");
      const { accord } = await appel("prevoir", { ref, revision: d.revision, valeur: frais(valeur) });
      const { relu } = await appel("appliquer", { ref, accord, confirmer: true });
      return { ...vue(d), valeur: relu, dit };
    });
  }
  function carteVoix() {
    const c = carte("Read aloud");
    const vue = d => ({ valeur: d.valeur, choix: d.choix.map(v => [v, (1 + parseInt(v, 10) / 100).toLocaleString("en-GB") + " ×"]) });
    const l = choix("Speed", "On this device", () => poster("/api/cockpit/cap", { action: "lire_vitesse" }).then(vue), async valeur => {
      const d = await poster("/api/cockpit/cap", { action: "regler_vitesse", valeur });
      document.dispatchEvent(new Event("vitesse-voix"));
      return { ...vue(d), dit: "Saved for this device." };
    });
    c.append(l); l.charger(); return c;
  }
  /* Propre à l'appareil : index.html relit ce choix avant le premier rendu. */
  function carteStyle() {
    const c = carte("Appearance"), l = el("label", "ui-choix"), t = el("span"), i = el("input", "ui-bascule");
    t.append(el("span", "", "Purple glass"), el("span", "ui-precision", "Turn off for the classic appearance on this device"));
    i.type = "checkbox"; i.setAttribute("role", "switch"); i.checked = document.body.classList.contains("verre");
    i.onchange = () => {
      document.body.classList.toggle("verre", i.checked);
      try { localStorage.setItem("qg.style", i.checked ? "verre" : "classique"); } catch (e) { console.error(e); }
    };
    l.append(t, i); c.append(l); return c;
  }
  /* Deux facteurs, lus par les longueurs de jetons.css ; le texte s'ajoute au grossissement du téléphone. */
  function carteTaille() {
    const c = carte("Text size"), racine = document.documentElement.style, noms = { texte: "Text", interface: "Interface" };
    const lire = cle => Number(racine.getPropertyValue("--z-" + cle)) || 1;
    for (const cle in noms) {
      const l = el("div", "ui-choix"), g = el("div", "ui-pas"), dit = el("output"), t = el("span");
      t.append(el("span", "", noms[cle]), note(cle === "texte" ? "All text" : "Buttons, icons, and spacing"));
      const bouton = (signe, nom, pas) => {
        const b = el("button", "ui-btn icone", signe); b.type = "button"; b.setAttribute("aria-label", nom + " : " + noms[cle].toLowerCase());
        b.onclick = () => {
          racine.setProperty("--z-" + cle, Math.min(1.3, Math.max(.8, Math.round(lire(cle) * 10 + pas) / 10))); peindre();
          try { localStorage.setItem("qg.taille", JSON.stringify({ texte: lire("texte"), interface: lire("interface") })); } catch (e) { console.error(e); }
        };
        return b;
      };
      const moins = bouton("−", "Decrease", -1), plus = bouton("+", "Increase", 1);
      const peindre = () => { const v = lire(cle); dit.textContent = Math.round(v * 100) + " %"; dit.setAttribute("aria-label", noms[cle] + " " + dit.textContent); moins.setAttribute("aria-disabled", v <= .8); plus.setAttribute("aria-disabled", v >= 1.3); };
      peindre(); g.append(moins, dit, plus); l.append(t, g); c.append(l);
    }
    return c;
  }
  const RELANCE = "Saved for new conversations.";
  function carteModeles() {
    const c = carte("Models");
    const principal = choixModele("model.default", "Default model", "Used when a conversation has no selected model", "", RELANCE);
    const routines = choixModele("cron.model", "Routines", "", "Same as the default model", "Saved for the next run");
    c.append(principal); principal.charger();
    return c;
  }
  // L'une après l'autre : une vingtaine de demandes d'un coup en perdait.
  const charger = async lignes => { lignes = lignes.filter(l => l.charger); for (const l of lignes) l.fermer(); for (const l of lignes) if (l.isConnected) await l.charger(); };
  /* Replié, une ligne ; les listes se chargent à l'ouverture. */
  function groupe(nom, lignes) {
    const d = el("details", "ui-famille"), t = el("div", "ui-table"); d.dataset.bloc = nom;
    d.append(el("summary", "", nom), t); t.append(...lignes);
    d.addEventListener("toggle", () => { if (d.open) charger(lignes); });
    return d;
  }
  function groupes(config, permis) {
    // Un /model tapé dans la conversation passe devant : son réglage d'ici n'aurait aucun effet.
    const usages = lot => config.usages.filter(x => x.lot === lot && permis.usages.includes(x.ref) && !x.source.startsWith("/model"))
      .map(x => ({ ...x, nom: lot === "crons" ? window.NOMS.clair(x.nom) : x.nom })).sort((a, b) => a.nom.localeCompare(b.nom, "en"));
    const ailleurs = texte => el("p", "ui-precision ui-choix-libre", texte);
    // Régler toutes les conversations change chacune ; en régler une ne change que « Toutes à la fois ».
    const toutes = choixModele("politique", "All conversations", "", "", "Saved for the next message");
    const chacune = usages("topics").map(x => choixModele(x.ref, x.nom, "", "Same as the default model", RELANCE));
    toutes.apres = () => charger(chacune);
    for (const l of chacune) l.apres = () => charger([toutes]);
    return [
      groupe("By conversation", [toutes, ...chacune,
        ailleurs("Other conversations have their own settings.")]),
      groupe("By routine", usages("crons").map(x => choixModele(x.ref, x.nom, x.etat === "En pause" ? "Paused" : "", "Same as other routines", "Saved for the next run"))
        .concat(ailleurs("Other routines have their own settings.")))
    ];
  }
  // Recherche de l'en-tête : les blocs de la page, par leur nom ou un mot voisin.
  const BLOCS = [["Models", "default model routines gpt claude hermes"], ["By conversation", "model conversation topic telegram"], ["By routine", "model routine"],
    ["Text size", "text font interface increase decrease zoom scale"], ["Appearance", "appearance theme colors glass classic"], ["Read aloud", "speed voice listen"], ["Your ideas", "ideas suggestions choose instructions prompts"], ["Notifications", "notifications alerts"], ["Quiet hours", "notifications silence night"], ["On this device", "notifications test enable"]];
  const LIENS = { topics: "By conversation", usage: "By conversation", crons: "By routine", notifications: "Notifications" };
  const abri = s => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  function trouver(_, q) {
    const mots = abri(q).split(" ").filter(Boolean);
    return mots.length ? BLOCS.filter(b => mots.every(m => abri(b.join(" ")).includes(m))).map(([nom]) => ({ nom, detail: "Settings" })) : [];
  }
  let maj, demande = "", guet;
  function monter(zone, donnees, o) {
    let cible = demande || LIENS[new URLSearchParams(location.search).get("section")] || "", permis, config = donnees?.configuration;
    demande = "";
    const modeles = carteModeles(), gauche = el("div", "ui-registre"), droite = el("div", "ui-comptes"), deux = el("div", "ui-registre ui-registre-deux");
    gauche.append(window.QG_IDEAS.carte(o), carteTaille(), carteStyle(), modeles, carteVoix()); deux.append(gauche, droite); zone.append(deux);

    // Le bloc demandé par la recherche ou par un lien, dès qu'il existe.
    const montrer = () => {
      const b = cible && deux.querySelector('[data-bloc="' + cible + '"]'); if (!b) return;
      cible = ""; if (b.tagName === "DETAILS") b.open = true;
      b.scrollIntoView({ block: "start" });
    };
    guet = new MutationObserver(montrer); guet.observe(deux, { childList: true, subtree: true }); montrer();
    // Posés une seule fois : un relevé ne doit pas effacer un choix en cours.
    const poser = () => {
      if (!permis || !config || config.indisponible || config.version !== 1 || modeles.querySelector("details")) return;
      modeles.append(...groupes(config, permis));
    };
    maj = d => { config = d?.configuration; poser(); };
    const mien = maj;
    appel("lire").then(d => { if (maj === mien && d.contrat === 2) { permis = d; poser(); } }).catch(() => {});
  }
  return { monter, modele, trouver, chercher: nom => { demande = nom; }, maj: d => maj?.(d), demonter: () => { maj = null; guet?.disconnect(); } };
})();
