/* Activité, la boucle de VJ : des idées à choisir, ce qui est parti, les résultats, et ce que ses refus ont appris.
   Une même fiche sert au Suivi et au canevas. Lecture et gestes par le relais, POST /api/cap ; rien n'est dit fait avant la réponse. */
(function () {
  "use strict";
  const PHASES = {   // phase -> [pastille, libellé]
    choisir: ["decider", "To choose"], besoin: ["decider", "Needs your input"], prepare: ["file", "Under review"],
    cours: ["travaille", "In progress"], verif: ["file", "Verification"], attente: ["attente", "Queued"], resultat: ["fait", "Result"],
  };
  const MAX = 3;

  async function poster(relais, corps, signal) {
    const r = await fetch(relais + "/cap", { method: "POST", credentials: "same-origin", cache: "no-store", signal,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
    return { ok: r.ok, code: r.status, ...(await r.json().catch(() => ({}))) };
  }

  window.CAP_BOUCLE = function ({ brouillons, choix, noeud: h, point, chevron, age, nom, RELAIS, signal, change, choixModele, modeleVoulu, modeleActif, converser }) {
    let etat = window.BRIQUES.lire("qg.copie.boucle").lu || null, empreinte = "", serie = 0, envoi = false, ouverte = null, dit = ["", ""];
    let parti = null;   // la fiche que VJ vient de lancer : elle reste à sa place et dit ce qui se passe
    const estPartie = (f) => f.id === parti?.id && ["cours", "verif", "prepare"].includes(f.phase);
    const toutes = new Set();
    let affiches = [];   // l'ordre de « À choisir » à l'écran
    const avis = h("p", { class: "cap-message", role: "status" });
    const volet = (ton, titre) => {
      const n = h("span", { class: "cap-n" }), corps = h("div", {});
      return { n, corps, el: h("section", { class: "cap-volet cap-boucle", "data-ton": ton }, h("h2", {}, point(ton), titre, n), corps) };
    };
    const choisir = volet("decider", "To choose"), resultats = volet("fait", "Results");
    choisir.el.append(avis);
    const enCours = h("div", {});
    const appris = h("details", { class: "cap-volet cap-repli cap-boucle" }), apprisCorps = h("div", {});
    appris.append(h("summary", { "data-cle": "appris" }, "What you've taught me", chevron()), apprisCorps);

    const btn = (texte, click, classe = "", attrs = {}) => h("button", { type: "button", class: "ui-btn " + classe, click, ...attrs }, texte);
    const fiches = (projet) => (etat?.fiches || []).filter(f => !projet || f.projet === projet);
    // Un projet en pause ne réclame rien : ses idées restent dans sa branche.
    const aChoisir = (projet) => fiches(projet).filter(f => (f.phase === "choisir" || f.phase === "besoin") && !etat.projets[f.projet]?.pause);
    const ton = (f) => f.phase === "cours" && f.file ? "file" : PHASES[f.phase][0];
    const libelle = (f) => f.phase === "cours" && f.file ? "Starting soon" : PHASES[f.phase][1];

    function poser(lu) {
      const texte = JSON.stringify(lu);
      if (texte === empreinte) return false;
      empreinte = texte; etat = lu;
      window.BRIQUES.ecrire("qg.copie.boucle", { lu });
      return true;
    }
    async function lire() {
      if (!RELAIS || envoi) return;
      const mien = ++serie;
      let r = null;
      try { r = await poster(RELAIS, { action: "lire_boucle" }, signal); } catch (e) { /* réseau coupé : dit plus bas */ }
      if (signal.aborted || mien !== serie || envoi) return;
      if (!r?.ok) { if (!etat) dire("Ideas unavailable right now.", "ko"); return; }
      if (poser(r.boucle)) { dessiner(); change(); }
      return true;
    }
    function dire(texte, t) { dit = [texte, t]; avis.textContent = texte; avis.dataset.ton = t || ""; }
    async function geste(action, corps = {}) {
      if (envoi) return null;
      envoi = true; serie++;
      dire("Envoi…");
      let r = null;
      try { r = await poster(RELAIS, { action, ...corps }, signal); } catch (e) { /* sans réponse : dit plus bas */ }
      envoi = false;
      if (signal.aborted) return null;
      if (r?.ok && corps.id) brouillons.delete(corps.id);
      if (r?.ok && corps.id) parti = { id: corps.id, phase: fiches().find(f => f.id === corps.id)?.phase, rang: affiches.indexOf(corps.id), texte: r.message };
      if (r?.boucle) poser(r.boucle);
      if (r?.ok) dire(r.message, "ok");
      else dire(r?.erreur || (r?.code === 401 ? "Session expired. Sign in again." : "No confirmation. Check the status before retrying."), "ko");
      dessiner(!!r?.ok); change();   // refusé : le texte tapé reste là
      return { ok: !!r?.ok, texte: dit[0] };
    }

    /* ---- la fiche ---- */
    const ligne = (titre, texte, attention) => texte ? h("p", { class: "cap-b-ligne", "data-attention": attention ? "" : null }, h("b", {}, titre), " ", texte) : null;
    // L'agent rend « Résultat : », « Lien : », « Preuve : ». Seule une adresse http devient un lien.
    function retour(texte) {
      return String(texte || "").split(/\n+|\s+(?=(?:Lien|Preuve)\s*:)/).map(l => l.trim()).filter(Boolean).slice(0, 8).map(l => {
        const m = l.match(/^(Résultat|Lien|Preuve)\s*:\s*(.*)$/i), p = h("p", { class: "cap-b-ligne" });
        if (m) p.append(h("b", {}, m[1]), " ");
        for (const bout of (m ? m[2] : l).split(/(https?:\/\/[^\s<>"')\]]+)/)) p.append(/^https?:\/\//.test(bout)
          ? h("a", { href: bout, target: "_blank", rel: "noopener noreferrer" }, bout.replace(/^https?:\/\/|\/$/g, "")) : bout);
        return p;
      });
    }
    // `rendu` reçoit la réponse du serveur : le canevas y ferme sa fiche.
    function corps(id, rendu = () => {}) {
      const f = fiches().find(x => x.id === id);
      if (!f) return h("p", { class: "cap-absence" }, "This idea has just been archived.");
      const statut = h("p", { class: "cap-message", role: "status" }), actions = h("div", { class: "cap-actions" }), zone = h("div", { class: "cap-b-fiche" });
      async function agir(action, plus) {
        zone.setAttribute("aria-busy", "true"); statut.textContent = "Envoi…";
        for (const b of zone.querySelectorAll("button")) b.disabled = true;
        const r = await geste(action, { id, ...plus });
        if (!r) return;
        const partie = r.ok && ["boucle_oui", "boucle_autrement"].includes(action) && fiches().find(x => x.id === id)?.carte;
        if (/^t_[0-9a-f]{8}$/.test(partie)) return converser(partie, true);   // un travail neuf s’ouvre dans le Chat : la demande, puis la réponse
        zone.removeAttribute("aria-busy"); statut.textContent = r.texte; statut.dataset.ton = r.ok ? "ok" : "ko";
        for (const b of zone.querySelectorAll("button")) b.disabled = false;
        rendu(r);
      }
      const brouillon = brouillons.get(id);
      const formulaires = {
        autrement: ["Tell the agent what to do", "Start", motif => agir("boucle_autrement", { motif, ...modeleVoulu(id, f.modele) })],
        non: ["Why? This idea will not be suggested again.", "Reject", (motif, portee) => agir("boucle_non", { motif, portee }), true, true],
        corriger: [f.phase === "besoin" ? "Your reply to the agent" : "What needs to change?", "Send", motif => agir("boucle_corriger", { motif })],
      };
      function phrase(type, reprise = false) {
        const [titre, bouton, envoyer, portee, facultatif] = formulaires[type];
        const champ = h("textarea", { rows: "2", maxlength: 600, autocomplete: "off", enterkeyhint: "send", id: "b-" + id, required: facultatif ? null : "",
          keydown: e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } } });
        let ou = reprise ? brouillon.ou : "projet";
        if (reprise) champ.value = brouillon.texte;
        const memoriser = () => brouillons.set(id, { type, phase: f.phase, texte: champ.value, ou });
        champ.addEventListener("input", memoriser);
        memoriser();
        const portees = portee ? h("div", { class: "cap-actions", role: "group", "aria-label": "Remember for" }, ...[["projet", "This project"], ["partout", "Everywhere"]].map(([k, t]) =>
          btn(t, e => { ou = k; memoriser(); for (const b of e.target.parentNode.children) b.setAttribute("aria-pressed", String(b === e.target)); }, "", { "aria-pressed": String(k === ou) }))) : null;
        const form = h("form", { class: "cap-champ", submit: e => { e.preventDefault(); envoyer(champ.value.trim(), ou); } },
          h("label", { for: champ.id }, titre), champ, portees,
          h("div", { class: "cap-actions" }, h("button", { type: "submit", class: "ui-btn fort" }, bouton), btn("Back", () => { brouillons.delete(id); form.replaceWith(actions); actions.querySelector("button")?.focus(); }, "calme")));
        actions.replaceWith(form); if (!reprise) champ.focus();
      }
      const arreter = (texte) => btn(texte, e => {
        if (e.target.classList.contains("arme")) return agir("boucle_arreter");
        e.target.classList.add("arme"); e.target.textContent = "Confirm";
      }, "calme");
      const attendu = f.phase === "besoin";
      const corriger = () => btn(attendu ? "Reply" : "Correct", () => phrase("corriger"));
      let options = null;
      if (f.phase === "choisir") {
        if (f.choix.length) {
          if (!choix.has(id)) choix.set(id, Number(f.conseil) || 0);
          options = h("div", { class: "cap-b-choix", role: "radiogroup", "aria-label": "Your choice" }, ...f.choix.map((c, i) => {
            const champ = h("input", { type: "radio", name: "choix-" + id, change: () => choix.set(id, i) });
            champ.checked = choix.get(id) === i;
            return h("label", {}, champ, h("span", {}, h("b", {}, c.nom, i === (Number(f.conseil) || 0) ? h("small", {}, "Recommended") : null), c.effet));
          }));
        }
        actions.append(
          btn("Yes", () => agir("boucle_oui", { choix: f.choix.length ? String(choix.get(id)) : "", ...modeleVoulu(id, f.modele) }), "fort"),
          btn("Another way", () => phrase("autrement")),
          btn("No", () => phrase("non")));
      } else if (f.phase === "besoin" || f.phase === "attente") actions.append(btn(f.bouton || "Continue", () => agir("boucle_continuer"), "fort"), corriger(), arreter("Stop"));
      else if (f.phase === "resultat") actions.append(btn("Accept result", () => agir("boucle_arreter"), "fort"), ...(f.apres ? [btn("Start the next step", () => agir("boucle_continuer"))] : []), corriger());
      else if (f.phase === "cours" || f.phase === "verif") actions.append(arreter("Stop"));
      const modele = f.phase === "choisir" ? choixModele(id, f.modele) : null;
      const parler = /^t_[0-9a-f]{8}$/.test(f.carte) ? h("button", { type: "button", class: "cap-lien cap-b-parler", click: () => converser(f.carte) }, "Open conversation", chevron()) : null;
      const fini = f.phase === "resultat" || f.phase === "besoin";
      const pris = f.choix[f.choisi];
      const lance = estPartie(f);
      if (lance) { statut.textContent = parti.texte; statut.dataset.ton = "ok"; }
      zone.append(...[lance ? statut : null, ...(fini ? retour(f.texte || "The agent left no report.") : [
        ligne("You asked for", f.demande), h("p", {}, f.pourquoi), ligne("What you gain", f.gain), f.phase !== "choisir" && pris ? ligne("Your choice", pris.nom) : null, ligne("Model", modeleActif(f.carte)), f.phase === "attente" ? ligne("What's missing", f.texte) : null]),
        options, ligne("Spending", f.depense, true), ligne("Message sent", f.message, true), f.phase === "resultat" ? ligne("Next", f.apres) : f.demande ? null : ligne("Your turn", f.toi, true),
        f.phase === "choisir" ? ligne("Good to know", f.avis, true) : null, actions, lance ? null : statut, modele ? h("div", { class: "cap-b-regle" }, "Model", modele) : null, parler].filter(Boolean));
      // Le serveur relit la fiche par son identifiant ; les champs lus à voix haute (texte_lu) disent seulement si elle a changé.
      actions.corps = { action: "lecture", idee: id };
      window.ECOUTER?.(actions, "idee:" + id, () => JSON.stringify([f.phase, f.quoi, f.pourquoi, f.gain, f.choix, f.depense, f.message, f.toi, f.demande, f.avis, f.texte, f.apres]), "", true);
      if (brouillon?.phase === f.phase) phrase(brouillon.type, true);
      return zone;
    }

    /* ---- le Suivi ---- */
    function rang(f, plus) {
      const ouvert = ouverte === f.id;
      return h("li", {}, h("button", { type: "button", class: "cap-rang", "data-cle": f.id, "aria-expanded": String(ouvert),
        click: () => { ouverte = ouvert ? "" : f.id; parti = null; dessiner(true); } },
        point(ton(f)), h("span", { class: "cap-rang-nom" }, nom(f.projet)), h("span", { class: "cap-rang-quoi" }, f.quoi),
        plus || h("span", {}), chevron()), ouvert ? corps(f.id) : null);
    }
    function liste(v, cle, lot, vide) {
      const visibles = toutes.has(cle) ? lot : lot.slice(0, MAX);
      v.n.textContent = lot.filter(f => !estPartie(f)).length || "";
      v.el.toggleAttribute("data-vide", !lot.length);
      v.corps.replaceChildren(lot.length ? h("ul", {}, ...visibles.map(f => rang(f))) : h("p", { class: "cap-absence" }, vide),
        ...(lot.length > MAX ? [btn(toutes.has(cle) ? "Collapse" : `${lot.length - MAX} autre${lot.length > MAX + 1 ? "s" : ""}`, () => {
          toutes.has(cle) ? toutes.delete(cle) : toutes.add(cle); dessiner(true);
        }, "calme", { "data-cle": cle })] : []));
    }
    // Une idée par projet d'abord : trois sujets différents valent mieux que trois fois le même.
    function ordre(lot) {
      const rangs = new Map(), n = new Map();
      for (const f of lot) { const k = n.get(f.projet) || 0; n.set(f.projet, k + 1); rangs.set(f.id, (f.phase === "besoin" ? -9 : 0) + k); }
      return [...lot].sort((a, b) => rangs.get(a.id) - rangs.get(b.id));
    }
    const panneaux = [choisir.el, resultats.el, enCours, appris];
    // Un texte commencé n'est jamais effacé par une relecture, même clavier fermé.
    const occupe = () => panneaux.some(p => [...p.querySelectorAll("textarea, input[type=text]")].some(c => c === document.activeElement || c.value.trim())
      || (document.activeElement?.closest("select") && p.contains(document.activeElement)));   // liste ouverte
    function dessiner(force) {
      if (!etat || (!force && occupe())) return;
      const cle = panneaux.some(p => p.contains(document.activeElement)) ? document.activeElement.dataset.cle : null;
      const lot = ordre(aChoisir());
      if (ouverte === null || (ouverte && !fiches().some(f => f.id === ouverte))) ouverte = lot[0]?.id ?? null;
      const lancee = fiches().find(estPartie);
      if (lancee && parti.rang >= 0) lot.splice(parti.rang, 0, lancee);
      affiches = lot.map(f => f.id);
      avis.hidden = !!lancee && ouverte === lancee.id;   // déjà dit dans la fiche
      liste(choisir, "choisir", lot, etat.prepare ? "Preparing ideas." : "Open a project to request ideas.");
      liste(resultats, "resultats", fiches().filter(f => f.phase === "resultat").sort((a, b) => b.fini - a.fini), "Work you start will appear here with a link.");
      const partis = fiches().filter(f => ["cours", "verif", "prepare", "attente"].includes(f.phase) && !affiches.includes(f.id));
      enCours.replaceChildren(partis.length ? h("ul", {}, ...partis.map(f => rang(f, f.phase === "cours" && !f.file && f.debut ? age(f.debut) : h("span", { class: "cap-age" }, libelle(f))))) : "");
      dessinerAppris();
      if (cle) panneaux.map(p => p.querySelector(`[data-cle="${CSS.escape(cle)}"]`)).find(Boolean)?.focus({ preventScroll: true });
    }
    // Notification touchée : la fiche s'ouvre et vient sous les yeux, même au-delà des trois premières.
    function montrer(id) {
      const f = fiches().find(x => x.id === id || x.carte === id || x.source === id);
      if (!f) return false;
      const trouver = () => panneaux.map(p => p.querySelector(`[data-cle="${CSS.escape(f.id)}"]`)).find(Boolean);
      ouverte = f.id; dessiner(true);
      if (!trouver()) { toutes.add(f.phase === "resultat" ? "resultats" : "choisir"); dessiner(true); }
      const el = trouver();
      el?.scrollIntoView({ block: "start" }); el?.focus({ preventScroll: true });
      return !!el;
    }
    function duree(s) { return s < 5400 ? Math.round(s / 60) + " min" : s < 172800 ? Math.round(s / 3600) + " h" : Math.round(s / 86400) + " j"; }
    function dessinerAppris() {
      const m = etat.mesures, ou = r => r.portee === "partout" ? "Everywhere" : nom(r.portee);
      const champ = h("input", { type: "text", maxlength: 600, id: "b-regle", autocomplete: "off", enterkeyhint: "send", required: "" });
      apprisCorps.replaceChildren(...[
        m.choix ? h("p", { class: "cap-absence" }, [`${m.oui} oui sur ${m.choix} choix`, m.delai ? `result in ${duree(m.delai)}` : null,
          m.revenus ? `${m.revenus} refus revenu${m.revenus > 1 ? "s" : ""}` : "no feedback received"].filter(Boolean).join(" · ")) : null,
        etat.regles.length ? h("ul", {}, ...etat.regles.map(r => h("li", { class: "cap-b-regle" }, h("span", {}, r.texte, h("small", {}, ou(r))),
          btn("Forget", () => geste("boucle_oublier", { id: r.id }), "calme", { "aria-label": "Oublier : " + r.texte })))) : null,
        h("form", { class: "cap-champ", submit: e => { e.preventDefault(); geste("boucle_regle", { motif: champ.value.trim(), portee: "partout" }); } },
          h("label", { for: champ.id }, "Add a rule"), h("div", { class: "cap-b-saisie" }, champ, h("button", { type: "submit", class: "ui-btn" }, "Remember"))),
        etat.ecartees.length ? h("details", { class: "cap-repli" }, h("summary", {}, "Ideas dismissed for you", h("span", { class: "cap-n" }, etat.ecartees.length), chevron()),
          h("ul", {}, ...etat.ecartees.map(x => h("li", {}, h("b", {}, nom(x.projet)), " ", x.quoi, h("small", {}, x.motif || ""))))) : null].filter(Boolean));
    }
    return {
      choisir: choisir.el, resultats: resultats.el, enCours, appris, lire, geste, corps, rangDe: (f) => estPartie(f) ? parti.phase : f.phase, ton, libelle, fiches, aChoisir, dessiner, montrer,
      bilan: (id) => etat?.bilans?.[id],
      projet: (id) => etat?.projets[id] || {}, prepare: () => !!etat?.prepare, pret: () => !!etat,
      // Cartes déjà portées par une fiche, ou par une idée écartée : ne pas les montrer deux fois.
      connue: (id) => fiches().some(f => f.source === id || f.carte === id) || !!etat?.ecartees.some(x => x.source === id),
    };
  };
  window.CAP_BOUCLE.poster = poster;
})();
