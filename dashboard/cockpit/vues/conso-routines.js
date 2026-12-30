/* Carte « Routines » de la page Usage : les 10 routines les plus chères sur 7 jours, et les muettes.
   Données : bloc `cout_routines` (tokens, $ et passages par routine). Appelé par sante.js : window.CONSOROUTINES.panneau(d, o).
   Un appui sur une ligne l'ouvre : planning, dernier et prochain passage, et Supprimer (2 appuis, corbeille côté serveur). */
(function () {
  "use strict";

  const supprimable = (r) => /^cron:/.test(r.id) || /^timer:user:/.test(r.id);

  function panneau(d, o) {
    const B = window.PANNEAUX;
    const C = d.cout_routines;
    const pan = (droite, ...corps) => B.panneau(o, "Routines", "horloge", droite, ...corps);
    if (!C || !Array.isArray(C.routines)) return pan(null, o.vide(o.absent(d, "cout_routines") || "no routine usage report"));
    const sup = (() => { try { return JSON.parse(localStorage.getItem("rt-supprimees") || "{}"); } catch (e) { return {}; } })();
    const toutes = C.routines.filter((r) => !sup[r.id]);
    const total = C.total_usd || toutes.reduce((t, r) => t + (r.usd_semaine || 0), 0);
    const top = toutes.slice().sort((a, b) => (b.usd_semaine || 0) - (a.usd_semaine || 0)).slice(0, 10);
    /* muette = routine Hermès (cron) sans passage en 7 jours. Les timers et lignes de crontab sans passage sont du système : comptés à part, jamais proposés au retrait ici */
    const muettes = toutes.filter((r) => !r.passages_7j && /^cron:/.test(r.id));
    const systeme = toutes.filter((r) => !r.passages_7j && !/^cron:/.test(r.id)).length;
    const max = Math.max(1e-9, ...top.map((r) => r.usd_semaine || 0));
    const quand = (t) => (t ? new Date(t * 1000).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "jamais");

    const retrait = (r, cible) => {
      const RELAIS = document.body.dataset.relais ?? (document.body.dataset.api ?? "/api");
      const note = o.h("p", { class: "rb-note", "aria-live": "polite" });
      const btn = o.h("button", { class: "rt-supprimer ui-btn", type: "button", text: "Delete" });
      let delai = 0;
      btn.addEventListener("click", () => {
        if (!btn.classList.contains("arme")) {
          btn.classList.add("arme"); btn.textContent = "Confirm";
          note.textContent = "Press again to delete. You can restore it from Trash.";
          delai = setTimeout(() => { btn.classList.remove("arme"); btn.textContent = "Delete"; note.textContent = ""; }, 5000);
          return;
        }
        clearTimeout(delai); btn.disabled = true; note.textContent = "Envoi…";
        fetch(RELAIS + "/routine", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "supprimer", id: r.id }) })
          .then((rep) => rep.json().catch(() => ({})).then((j) => ({ rep, j })))
          .then(({ rep, j }) => {
            if (rep.ok && j.ok !== false) {
              sup[r.id] = Date.now();
              try { localStorage.setItem("rt-supprimees", JSON.stringify(sup)); } catch (e) { /* stockage plein */ }
              cible.remove(); return;
            }
            btn.disabled = false; note.className = "rb-note ko";
            note.textContent = rep.status === 401 ? "Session expired. Sign in to the dashboard again." : "Rejected: " + (j.erreur || "HTTP " + rep.status);
          })
          .catch((e) => { btn.disabled = false; note.className = "rb-note ko"; note.textContent = "Could not reach the server: " + e.message; });
      });
      return o.h("div", { class: "rt-gerer" }, btn, note);
    };

    if (C.releve) {
      const formats = { jour: "24 heures", semaine: "7 jours", cumul: "Available total" };
      const categories = { automatique: "Automatic", direct: "Direct", interactif: "Interactive", non_attribue: "Unassigned" };
      const n = (v) => v == null ? "inconnu" : v.toLocaleString("en-GB");
      const date = (v) => new Date(v * 1000).toLocaleString("en-GB", { timeZone: C.releve.fuseau });
      const postes = (p) => p ? `${n(p.entree)} uncached input · ${n(p.sortie)} sortie · ${n(p.cache_lu)} cache lu · ${n(p.cache_ecrit)} cache writes` : "Usage unknown";
      const volume = (r) => [r.appels != null ? `${n(r.appels)} Hermes calls` : null,
        r.lignes_proxy ? `${n(r.lignes_proxy)} proxy reports` : null].filter(Boolean).join(" · ") || "not measured";
      const choix = o.h("select", { "aria-label": "Routine reporting period" }, Object.entries(formats).map(([value, text]) => o.h("option", { value, text })));
      choix.value = "semaine";
      const corps = o.h("div", { class: "cp-liste" });
      function afficher() {
        const periode = C.releve.periodes[choix.value];
        const sections = Object.entries(categories).map(([id, nom]) => {
          const tot = periode.totaux[id];
          const details = o.h("details", id === "automatique" ? { open: "" } : {},
            o.h("summary", { text: nom + ` · ${tot ? volume(tot) : "not measured"}` }),
            o.h("p", { class: "rb-note", text: tot?.postes ? `Hermes: ${postes(tot.postes)}` : "Hermes counters unavailable" }),
            ...(tot?.postes_proxy ? [o.h("p", { class: "rb-note", text: `Proxy : ${postes(tot.postes_proxy)}` })] : []));
          for (const r of periode.lignes.filter((l) => l.categorie === id && !sup[l.id] && (l.id !== id || l.postes || l.postes_proxy))) {
            const bloc = o.h("details", { class: "cr-item" });
            const m = toutes.find((ligne) => ligne.id === r.id);
            bloc.append(o.h("summary", { class: "cr-tete", text: r.nom + ` · ${volume(r)}` }),
              o.h("div", { class: "cr-det" },
                o.h("p", { class: "rb-note", text: `${n(r.passages)} runs · Hermes: ${postes(r.postes)}` }),
                ...(r.postes_proxy ? [o.h("p", { class: "rb-note", text: `Proxy : ${postes(r.postes_proxy)}` })] : []),
                ...Object.entries(r.modeles).flatMap(([modele, info]) => [o.h("p", { class: "rb-note", text: `${modele} (${info.statut}) · ${volume({ ...info, appels: info.appels || null })}${info.sous_agents ? `, dont ${n(info.sous_agents)} de sous-agents` : ""}` }),
                  ...Object.entries(info.postes || {}).map(([role, p]) => o.h("p", { class: "rb-note", text: `${role === "principal" ? "Parent" : "Sous-agents"} : ${postes(p)}` }))]),
                ...(m ? [o.h("p", { class: "rb-note", text: `${m.planning || "Unscheduled"} · last: ${quand(m.dernier)} · next: ${quand(m.prochain)}` }),
                  ...(supprimable(m) ? [retrait(m, bloc)] : [])] : [])));
            details.append(bloc);
          }
          return details;
        });
        const couverture = C.releve.couverture;
        corps.replaceChildren(o.h("p", { class: "rb-note", text: `From ${date(periode.debut)} to ${date(periode.fin)} (Bangkok). Totals cover recorded activity.` }), ...sections,
          o.h("p", { class: "rb-note", text: `${n(periode.taches_sans_mesure)} tasks ran without a matching usage counter in this period. Some direct and auxiliary scripts lack a shared ID for reconciliation.` }),
          o.h("details", {}, o.h("summary", { text: "Report limits" }),
            o.h("p", { class: "rb-note", text: `${n(C.releve.ecarts.compteurs_proxy_non_additionnes ?? 0)} Hermes proxy-route counters excluded to avoid double counting in the available history. ${n(C.releve.ecarts.compteurs_archives_seuls ?? 0)} counters available only in archives and excluded from totals.` }),
            o.h("p", { class: "rb-note", text: "One proxy report can cover multiple model calls. Proxy and Hermes totals are listed separately because they may cover the same calls." }),
            o.h("p", { class: "rb-note", text: `${n(C.releve.ecarts.sessions_sans_lien ?? 0)} counters without a task link. ${n(C.releve.ecarts.catalogues_absents ?? 0)} catalogs missing. ${n(C.releve.ecarts.postes_proxy_manquants ?? 0)} incomplete proxy reports excluded from totals.` }),
            ...(couverture?.emetteurs ? [o.h("p", { class: "rb-note", text: `Collection: ${Object.entries(couverture.emetteurs).map(([nom, etat]) => `${nom} (${etat === "present" ? "observed" : "not observed"})`).join(", ")}.` })] : []),
            ...(couverture?.date && couverture?.debut ? [o.h("p", { class: "rb-note", text: `Check on ${date(couverture.debut)} to ${date(couverture.date)} : ${n(couverture.auxiliaires)} successful auxiliary observations excluded from totals because they could not be matched to other counters.` })] : []),
            ...(couverture?.pi_debut && couverture?.pi_fin ? [o.h("p", { class: "rb-note", text: `BriefTube Pi, from ${date(couverture.pi_debut)} to ${date(couverture.pi_fin)} : ${n(couverture.pi_appels)} calls in a separate report without per-task attribution.` })] : []),
            ...(C.releve.ecarts['compteurs_a_cheval_' + choix.value] ? [o.h("p", { class: "rb-note", text: `${n(C.releve.ecarts['compteurs_a_cheval_' + choix.value])} counters also cover calls outside this period and are excluded from totals.` })] : [])));
      }
      choix.addEventListener("change", afficher);
      afficher();
      return pan(null, choix, corps, o.h("button", { class: "cr-modeles ui-btn", type: "button", text: "Task model and effort", on: { click: () => o.aller("taches") } }));
    }

    /* une ligne qui s'ouvre au toucher : le détail est bâti à l'ouverture seulement */
    const ouvrable = (r, tete) => {
      const bloc = o.h("div", { class: "cr-item" });
      const bouton = o.h("button", { type: "button", class: "cr-tete", "aria-expanded": "false" }, tete);
      let det = null;
      bouton.addEventListener("click", () => {
        if (det) { det.remove(); det = null; bouton.setAttribute("aria-expanded", "false"); return; }
        det = o.h("div", { class: "cr-det" },
          o.h("p", { class: "rb-note", text: (r.planning || "unscheduled") + " · last: " + quand(r.dernier) + " · next: " + quand(r.prochain) }),
          o.h("p", { class: "rb-note", text: (r.passages_7j || 0) + " runs · " + (r.tokens_semaine ? o.compact(r.tokens_semaine) + " tokens · " : "") + COMMUN.dollars(r.usd_semaine || 0) + " over 7 days" + (r.mesure ? "" : " (not measured)") }),
          supprimable(r) ? retrait(r, bloc) : o.h("p", { class: "rb-note", text: "Protected routine. It cannot be deleted here." }));
        bloc.append(det); bouton.setAttribute("aria-expanded", "true");
      });
      bloc.append(bouton);
      return bloc;
    };

    const ligne = (r) => {
      const u = r.usd_semaine || 0;
      const barre = o.h("i", { class: "cr-b" });
      barre.style.width = Math.max(3, (100 * u) / max) + "%";
      return ouvrable(r, [
        o.h("span", { class: "cp-haut" }, o.h("span", { class: "cp-nom", text: r.nom }), o.h("b", { text: COMMUN.dollars(u) })),
        o.h("span", { class: "cp-barre" }, barre),
        o.h("span", { class: "cr-sous", text: (r.passages_7j || 0) + ((r.passages_7j || 0) > 1 ? " runs" : " run") + " · " + o.compact(r.tokens_semaine || 0) + " · " + Math.round((100 * u) / Math.max(1e-9, total)) + " %" })]);
    };

    const liste = o.h("div", { class: "cr-muettes" });
    const bm = o.h("button", { type: "button", class: "cr-muet", "aria-expanded": "false",
      text: muettes.length + " Hermes routines with no runs in 7 days" });
    bm.addEventListener("click", () => {
      const ouvert = bm.getAttribute("aria-expanded") === "true";
      bm.setAttribute("aria-expanded", ouvert ? "false" : "true");
      liste.replaceChildren(...(ouvert ? [] : muettes.map((r) => ouvrable(r, [o.h("span", { class: "cp-nom", text: r.nom })]))));
    });

    return pan(o.h("span", { class: "rb-pied", text: "7 j · " + COMMUN.dollars(total) }),
      o.h("button", { class: "cr-modeles ui-btn", type: "button", text: "Task model and effort", on: { click: () => o.aller("taches") } }),
      o.h("div", { class: "cp-liste" }, top.map(ligne)), bm, liste,
      o.h("p", { class: "rb-note", text: systeme + " timers and system tasks with no measured runs are excluded." }),
      o.h("p", { class: "rb-note", text: "Measured cost per routine, by subscription or API. Select a row for details and removal." }));
  }

  window.CONSOROUTINES = { panneau };
})();
