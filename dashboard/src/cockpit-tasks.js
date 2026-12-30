(() => {
  "use strict";

  const { el } = window.COMMUN;
  const formatHeure = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" });
  const formatJour = new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "short" });
  const formatDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
  const etats = {
    ok: ["ok", "Last run succeeded"],
    error: ["echec", "Last run failed"],
    blocked_config: ["echec", "Blocked by configuration"],
    delivery_queued: ["attention", "Delivery queued"],
    delivery_failed: ["echec", "Delivery failed"],
    interrupted: ["attention", "Last run interrupted"],
  };

  function etat(tache) {
    if (tache.declenchement_manque) return ["echec", "Failed to start"];
    if (tache.etat === "error") return ["echec", "Scheduling failed"];
    if (Object.hasOwn(etats, tache.dernier_etat)) return etats[tache.dernier_etat];
    if (!tache.dernier && !tache.dernier_etat) return ["jamais", "Never run"];
    return ["inconnu", "Last run status unknown"];
  }

  function groupe(tache) {
    if (tache.etat === "completed") return "terminees";
    if (tache.etat === "paused" || (!tache.actif && tache.etat !== "error")) return "pause";
    if (etat(tache)[0] === "echec") return "echec";
    return "venir";
  }

  function jour(date) {
    if (!Number.isFinite(date)) return "No scheduled date";
    const maintenant = new Date();
    const aujourdHui = maintenant.toDateString();
    maintenant.setDate(maintenant.getDate() + 1);
    const echeance = new Date(date).toDateString();
    if (echeance === aujourdHui) return "Today";
    if (echeance === maintenant.toDateString()) return "Tomorrow";
    return formatJour.format(date);
  }

  function monter(conteneur) {
    const vie = new AbortController();
    const barre = el("div", "ui-barre");
    const actualiser = el("button", "ui-btn calme", "Refresh");
    actualiser.type = "button";
    const ajouter = el("button", "ui-btn", "New task");
    ajouter.type = "button";
    barre.append(actualiser, ajouter);
    const message = el("p", "tc-msg");
    message.setAttribute("role", "status");
    const corps = el("div", "tc-corps");
    conteneur.classList.add("tc");
    conteneur.append(barre, message, corps);
    let taches;
    let ouverte;
    const deplies = new Set();
    const historique = new Map();
    const editeur = el("div", "tc-choix");
    corps.before(editeur);

    async function action(nom, valeurs = {}) {
      const response = await fetch("/api/cron", {
        method: "POST", body: JSON.stringify({ action: nom, ...valeurs }), signal: vie.signal,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.erreur || "Action unavailable.");
      return data;
    }

    function commande(label, fn) {
      const control = el("button", "ui-btn calme", label);
      control.type = "button";
      control.addEventListener("click", async () => {
        control.disabled = true;
        message.textContent = "";
        try { await fn(control); }
        catch (error) { if (!vie.signal.aborted) message.textContent = error.message; }
        finally { control.disabled = false; }
      });
      return control;
    }

    function formulaire(tache) {
      const form = el("form", "tc-detail");
      let creation;
      const fields = [
        ["nom", "Name", "input", tache?.nom, 160],
        ["horaire", "Schedule", "input", tache?.horaire_source, 200],
        ["instruction", "Instructions", "textarea", tache?.instruction, 32000],
        ["repertoire", "Project folder (optional)", "input", tache?.repertoire, 4096],
      ];
      for (const [key, titre, tag, valeur, limite] of fields) {
        const label = el("label", "tc-detail", titre);
        const input = el(tag, "ui-champ");
        input.name = key;
        input.value = typeof valeur === "string" ? valeur : "";
        input.maxLength = limite;
        input.required = key !== "repertoire";
        if (key === "horaire") input.placeholder = "0 9 * * *";
        input.style.cssText = "display:block;width:100%;box-sizing:border-box";
        label.append(input);
        label.style.display = "block";
        form.append(label);
      }
      const save = el("button", "ui-btn", tache ? "Save" : "Create paused");
      save.type = "submit";
      form.append(save, commande("Cancel", () => editeur.replaceChildren()));
      form.addEventListener("submit", async event => {
        event.preventDefault();
        save.disabled = true;
        message.textContent = "";
        try {
          const values = Object.fromEntries(new FormData(form));
          for (const key of Object.keys(values)) values[key] = values[key].trim();
          if (!tache) {
            const contents = JSON.stringify(values);
            if (creation?.contents !== contents) creation = { contents, id: crypto.randomUUID() };
            values.request_id = creation.id;
          }
          const result = await action(tache ? "modifier" : "creer", { id: tache?.id, ...values });
          ouverte = result.tache.id;
          if (!result.tache.actif) deplies.add("pause");
          editeur.replaceChildren();
          await charger();
        } catch (error) {
          if (!vie.signal.aborted) message.textContent = error.message;
        } finally { save.disabled = false; }
      });
      editeur.replaceChildren(form);
      form.elements.nom.focus();
      editeur.scrollIntoView({ block: "nearest" });
    }
    ajouter.addEventListener("click", () => formulaire(), { signal: vie.signal });

    function carte(tache) {
      const [signal, statut] = etat(tache);
      const deployee = ouverte === tache.id;
      const ligne = el("div", "tc-tache" + (groupe(tache) === "pause" ? " pause" : "") + (deployee ? " ouverte" : ""));
      const bouton = el("button", "tc-tache-bouton");
      bouton.type = "button";
      bouton.dataset.tache = tache.id;
      bouton.setAttribute("aria-expanded", String(deployee));
      const prochain = Date.parse(tache.prochain);
      const dernier = Date.parse(tache.dernier);
      const heure = el("span", "tc-heure", Number.isFinite(prochain) ? formatHeure.format(prochain) : "");
      const nom = el("span", "tc-nom", tache.nom);
      nom.append(el("small", "", statut));
      const point = el("span", "tc-exec " + signal);
      point.setAttribute("aria-hidden", "true");
      point.append(el("span", "tc-signal"));
      bouton.append(heure, nom, point);
      bouton.addEventListener("click", () => {
        ouverte = deployee ? undefined : tache.id;
        dessiner();
        corps.querySelector(`[data-tache="${CSS.escape(tache.id)}"]`)?.focus({ preventScroll: true });
      });
      ligne.append(bouton);
      if (deployee) {
        const detail = el("div", "tc-choix");
        const rythme = tache.horaire && tache.horaire !== "?" ? "Schedule: " + tache.horaire : "";
        const passe = Number.isFinite(dernier) ? "Last run: " + formatDate.format(dernier) : "";
        const suivant = Number.isFinite(prochain) && tache.actif ? "Next run: " + formatDate.format(prochain) : "";
        const modele = tache.script_seul ? "Script" : "Model: " + (tache.modele || "Default");
        for (const texte of [rythme, passe, suivant, modele].filter(Boolean)) detail.append(el("p", "tc-detail", texte));
        if (tache.repertoire) detail.append(el("p", "tc-detail", tache.repertoire));
        const controls = el("div", "ui-barre");
        if (!tache.script_seul) controls.append(commande("Edit", () => formulaire(tache)));
        if (groupe(tache) !== "terminees") {
          controls.append(commande(tache.actif ? "Pause" : "Resume", async () => {
            await action(tache.actif ? "suspendre" : "reprendre", { id: tache.id });
            deplies.add("pause");
            await charger();
          }));
          if (tache.actif) controls.append(commande("Run now", async () => {
            if (!window.confirm("Run this task now with its current settings and destination?")) return;
            await action("lancer", { id: tache.id });
            historique.delete(tache.id);
            await charger();
          }));
        }
        controls.append(commande("History", async () => {
          const data = await action("historique", { id: tache.id });
          historique.set(tache.id, data.runs || []);
          dessiner();
        }));
        detail.append(controls);
        if (historique.has(tache.id)) {
          const runs = historique.get(tache.id);
          const list = el("ul", "tc-detail");
          for (const run of runs) {
            const date = Number.isFinite(run.started_at) ? formatDate.format(run.started_at * 1000) : "";
            const item = el("li", "", [date, run.title, run.execution_status].filter(Boolean).join(" · "));
            if (run.preview) item.append(el("p", "", run.preview));
            if (run.id && run.source !== "cron_output" && !run.id.startsWith("cron_output:")) {
              const link = el("a", "ui-btn calme", "Open conversation");
              link.href = "/chat?conversation=" + encodeURIComponent(run.id);
              item.append(link);
            }
            list.append(item);
          }
          detail.append(runs.length ? list : el("p", "tc-detail", "No runs recorded."));
        }
        ligne.append(detail);
      }
      return ligne;
    }

    function dessiner() {
      const haut = corps.querySelector(".tc-liste")?.scrollTop || 0;
      const liste = el("div", "tc-liste");
      const lots = { echec: [], venir: [], pause: [], terminees: [] };
      for (const tache of taches) lots[groupe(tache)].push(tache);
      for (const [cle, titre] of [["echec", "Failed"], ["venir", "Upcoming"], ["pause", "Paused"], ["terminees", "Completed"]]) {
        const lot = lots[cle];
        if (!lot.length) continue;
        lot.sort((a, b) => (Date.parse(a.prochain) || Infinity) - (Date.parse(b.prochain) || Infinity) || a.nom.localeCompare(b.nom, "en"));
        const repli = cle === "pause" || cle === "terminees";
        const bloc = el(repli ? "details" : "section", "tc-groupe " + cle);
        const enTete = el(repli ? "summary" : "h3", "tc-groupe-tete");
        const libelle = el("span", "", titre + " ");
        libelle.append(el("span", "tc-groupe-n", String(lot.length)));
        enTete.append(libelle);
        bloc.append(enTete);
        if (repli) {
          bloc.open = deplies.has(cle);
          bloc.addEventListener("toggle", () => {
            if (bloc.isConnected) deplies[bloc.open ? "add" : "delete"](cle);
          });
        }
        let precedent;
        for (const tache of lot) {
          const date = cle === "venir" && jour(Date.parse(tache.prochain));
          if (date && date !== precedent) bloc.append(el("h4", "tc-jour", date));
          bloc.append(carte(tache));
          precedent = date;
        }
        liste.append(bloc);
      }
      if (!liste.children.length) liste.append(el("p", "tc-vide", "No scheduled tasks."));
      corps.replaceChildren(liste);
      liste.scrollTop = haut;
    }

    async function charger() {
      if (actualiser.disabled) return;
      actualiser.disabled = true;
      message.className = "tc-msg plein";
      message.textContent = "Loading tasks…";
      try {
        const d = await action("liste");
        if (!Array.isArray(d.taches)) throw new Error("Couldn't read the task list.");
        taches = d.taches;
        dessiner();
        message.textContent = d.planificateur_actif === false ? "The Hermes scheduler is stopped." : "";
      } catch (erreur) {
        if (vie.signal.aborted) return;
        message.classList.add("ko");
        message.textContent = erreur.message;
      } finally {
        actualiser.disabled = false;
      }
    }

    actualiser.addEventListener("click", charger, { signal: vie.signal });
    window.addEventListener("online", charger, { signal: vie.signal });
    charger();
    return () => {
      vie.abort();
      conteneur.replaceChildren();
      conteneur.classList.remove("tc");
    };
  }

  let arreter;
  window.VUES.taches = {
    titre: "Tasks",
    monter(conteneur) {
      arreter?.();
      arreter = monter(conteneur);
    },
    demonter() {
      arreter?.();
      arreter = undefined;
    },
  };
})();
