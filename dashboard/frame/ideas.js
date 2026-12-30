(() => {
  "use strict";

  const { el } = window.COMMUN;
  const formatDate = new Intl.DateTimeFormat("en-US", { dateStyle: "short", timeStyle: "short" });

  function bouton(texte, action, classe = "calme") {
    const b = el("button", "ui-btn " + classe, texte);
    b.type = "button";
    b.addEventListener("click", action);
    return b;
  }

  async function envoyer(action, params = {}, signal) {
    const r = await fetch("/api/idees", {
      method: "POST", body: JSON.stringify({ action, ...params }), signal,
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.erreur || "Your ideas are unavailable.");
    return d;
  }

  function ouvrir(outils, declencheur) {
    const vie = new AbortController();
    const corps = el("div", "ui-registre");
    const barre = el("div", "ui-actions");
    const etat = el("p", "ui-precision");
    etat.setAttribute("role", "status");
    const contenu = el("div", "ui-registre");
    const decisions = new Map();
    const brouillons = new Map();
    let tests = [];
    let ancien = [];
    let relances = [];
    let selection;
    let histoireOuverte = false;
    let busy = false;
    let modifications = 0;

    const dire = (texte = "", erreur = false) => {
      etat.textContent = texte;
      etat.classList.toggle("ui-ecart", erreur);
    };
    const relancer = bouton("Run a new test", () => charger("refresh"));
    barre.append(relancer);
    corps.append(barre, etat, contenu);
    outils.ouvrirPanneau("Your ideas", corps, declencheur);
    outils.auFermerFiche(() => vie.abort());

    function ouvrirFil(id) {
      outils.aller("lanceur", { conversation: id });
    }

    function proposition(idee, actuelle = true) {
      const bloc = el("article", "ui-choix-libre");
      const actions = el("div", "ui-actions");
      const titre = el("h3", "", idee.title);
      const description = el("p", "", actuelle ? idee.description : idee.name + " · " + idee.subject);
      const label = el("label", "ui-precision", "Your feedback");
      const texte = el("textarea");
      texte.rows = 2;
      texte.maxLength = 3000;
      label.append(texte);
      const statut = el("p", "ui-precision");
      statut.setAttribute("role", "status");
      let decision = decisions.get(idee.id) || {};
      texte.value = brouillons.get(idee.id) ?? decision.feedback ?? "";
      texte.addEventListener("input", () => brouillons.set(idee.id, texte.value));
      let enCours = false;

      async function modifier(action, choix) {
        if (enCours || busy) return;
        enCours = true;
        modifications += 1;
        relancer.disabled = true;
        afficher();
        statut.textContent = action === "launch" ? "Starting in Hermes…" : "Saving…";
        try {
          if (action === "feedback" || texte.value.trim() !== (decision.feedback || "")) {
            const { entry } = await envoyer("feedback", {
              id: idee.id, decision: choix ?? decision.decision ?? "", feedback: texte.value.trim(),
            });
            decision = entry;
            decisions.set(idee.id, entry);
            brouillons.delete(idee.id);
          }
          if (action === "launch") {
            const { entry, warning } = await envoyer(action, { id: idee.id });
            decision = entry;
            decisions.set(idee.id, entry);
            statut.textContent = warning || (entry.session ? "Conversation started." : "Open Chat to confirm the launch.");
          } else {
            statut.textContent = "Saved.";
          }
        } catch (erreur) {
          statut.textContent = erreur.message;
        } finally {
          enCours = false;
          modifications -= 1;
          relancer.disabled = busy || modifications > 0;
          afficher();
        }
      }

      const retenir = bouton("Keep", () => modifier("feedback", decision.decision === "selected" ? "" : "selected"));
      const ecarter = bouton("Dismiss", () => modifier("feedback", decision.decision === "dismissed" ? "" : "dismissed"));
      const retour = bouton("Save feedback", () => modifier("feedback"));
      const lancer = bouton("Run in Chat", () => modifier("launch"), "fort");
      const voir = bouton("View conversation", () => ouvrirFil(decision.session));
      const demi = bouton("Open Chat", () => outils.aller("lanceur"));
      actions.append(retenir, ecarter, lancer, voir, demi);

      function afficher() {
        const partie = decision.pending || !!decision.session;
        retenir.setAttribute("aria-pressed", String(decision.decision === "selected"));
        ecarter.setAttribute("aria-pressed", String(decision.decision === "dismissed"));
        for (const commande of [retenir, ecarter, retour, lancer, texte]) commande.disabled = enCours;
        lancer.hidden = !actuelle || partie || decision.decision !== "selected";
        voir.hidden = !decision.session;
        demi.hidden = !decision.pending;
        if (decision.pending && !statut.textContent) statut.textContent = "Open Chat to confirm the launch.";
      }

      const sauvegarde = el("div", "ui-actions");
      sauvegarde.append(retour);
      bloc.append(titre, description, actions, label, sauvegarde, statut);
      afficher();
      return bloc;
    }

    function dessiner() {
      contenu.replaceChildren();
      if (tests.length) {
        const choix = el("select");
        for (const test of tests) choix.append(new Option(test.name + " · " + test.source, test.id));
        const courant = tests.find(test => test.id === selection) || tests[0];
        selection = courant.id;
        choix.value = selection;
        choix.addEventListener("change", () => {
          selection = choix.value;
          dessiner();
          contenu.querySelector("select")?.focus();
        });
        const label = el("label", "ui-choix-libre ui-precision", "Work to review");
        label.append(choix);
        const contexte = el("div", "ui-choix-libre");
        contexte.append(el("p", "", courant.subject));
        if (courant.lastFeedback) {
          const extrait = courant.lastFeedback.length > 260 ? courant.lastFeedback.slice(0, 260) + "…" : courant.lastFeedback;
          contexte.append(el("p", "ui-precision", "Feedback used in this test · " + extrait));
        }
        if (courant.session) {
          contexte.append(el("div", "ui-actions"));
          contexte.lastElementChild.append(bouton("Open source conversation", () => ouvrirFil(courant.session)));
        }
        const liste = el("div", "ui-table");
        liste.append(label, contexte, ...courant.ideas.map(idee => proposition(idee)));
        contenu.append(liste);
      } else {
        contenu.append(el("p", "ui-precision", "Add a project's next step or assign a Kanban ticket to this profile."));
      }
      if (ancien.length || relances.length) {
        const historique = el("details", "ui-famille ui-table");
        historique.append(el("summary", "", "History"));
        historique.open = histoireOuverte;
        historique.addEventListener("toggle", () => { if (historique.isConnected) histoireOuverte = historique.open; });
        const lot = el("div", "ui-sans-ecart");
        for (const entree of ancien) lot.append(proposition(entree.card, false));
        for (const { date, count } of relances) {
          lot.append(el("p", "ui-choix-note ui-precision",
            formatDate.format(date * 1000) + " · " + count + (count === 1 ? " item found" : " items found")));
        }
        historique.append(lot);
        contenu.append(historique);
      }
    }

    async function charger(action) {
      if (busy || modifications) return;
      busy = true;
      relancer.disabled = true;
      contenu.inert = true;
      dire("Looking for open work…");
      try {
        const d = await envoyer(action, {}, vie.signal);
        tests = d.cases;
        ancien = d.history;
        relances = d.refreshes;
        decisions.clear();
        for (const decision of d.decisions) decisions.set(decision.card.id, decision);
        dessiner();
        dire(d.ticketsAvailable ? "" : "Hermes Kanban is unavailable.", !d.ticketsAvailable);
      } catch (erreur) {
        if (!vie.signal.aborted) dire(erreur.message, true);
      } finally {
        busy = false;
        contenu.inert = false;
        relancer.disabled = false;
      }
    }

    charger("list");
  }

  function carte(outils) {
    const bloc = el("section", "ui-table");
    const ligne = el("div", "ui-choix");
    const ouvrirIdees = bouton("Open", () => ouvrir(outils, ouvrirIdees));
    ouvrirIdees.setAttribute("aria-label", "Open Your ideas");
    ligne.append(el("span", "", "Open work across your projects"), ouvrirIdees);
    bloc.append(el("h2", "ui-table-titre", "Your ideas"), ligne);
    return bloc;
  }

  window.QG_IDEAS = { carte };
})();
