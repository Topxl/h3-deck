/* Activité : le canevas des projets et les décisions. */
(function () {
  "use strict";
  window.VUES = window.VUES || {};

  window.VUES.carte = {
    titre: "Activity",
    _fin: null,
    monter(c, donnees, outils) {
      const sous = outils.h("div", { class: "mp-sous" });
      /* sous-menu d'Activité : la même rangée, au même endroit, pour toutes les vues de la page */
      const tete = outils.h("div", { class: "mp-tete" });
      const nav = outils.h("nav", { class: "ui-barre ui-segments", "aria-label": "Activity" });
      const entree = (texte, nom, ico, clic) => {
        const b = outils.h("button", { type: "button", class: "ui-btn calme", title: nom, "aria-label": nom }, outils.icone(ico), outils.h("span", { text: texte }));
        b.onclick = clic; nav.append(b); return b;
      };
      const canevas = entree("Canvas", "Project canvas", outils.ICONES.canevas, () => window.QG_TOILE.ouvrir());
      tete.append(nav);
      c.append(tete, sous);

      const saisie = { brouillons: new Map(), voulus: new Map(), choix: new Map() };
      const suivi = entree("To choose", "To choose", outils.ICONES.choix, null);
      suivi.hidden = true;
      suivi.classList.add("cap-suivi", "bascule");
      suivi.append(outils.h("b"));

      const grille = window.QG_ICONES.grille;
      const { h } = outils;
      const toile = window.QG_TOILE;
      const modifier = entree("Done", "Finish editing", window.QG_ICONES.valider, () => toile.modifier?.());
      modifier.dataset.modifier = "";
      modifier.hidden = true;
      function raccourcis(apps) {
        const liste = (apps || []).filter(a => /^https?:\/\//i.test(a.url) && URL.canParse(a.url));
        const origine = a => a.acces === "tailscale" ? "Private network" : a.groupe || "Other";
        const destinations = new Map();
        for (const a of liste) {
          const id = a.icone;
          const destination = new URL(a.url).href;
          const alias = [a.nom, a.description];
          const existant = destinations.get(destination);
          if (existant) {
            existant.alias = [...new Set([...existant.alias, ...alias])];
            continue;
          }
          destinations.set(destination, {
            id: "site:" + id, nom: a.nom, alias, groupe: origine(a), site: id, destination,
            ouvertureDirecte: a.ouverture_directe, href: destination,
            image: () => outils.icone(grille),
          });
        }
        return [...destinations.values()];
      }
      toile.sites = raccourcis(donnees?.micro_apps);
      function selection(active) {
        for (const b of nav.children) {
          if (b === active) b.setAttribute("aria-current", "page");
          else b.removeAttribute("aria-current");
        }
      }
      function retenirOnglet(onglet) {
        if (location.pathname !== "/activite") return;
        const adresse = new URL(location.href);
        if (onglet) adresse.searchParams.set("onglet", onglet);
        else adresse.searchParams.delete("onglet");
        COMMUN.remplacer(adresse);
      }
      const params = new URLSearchParams(location.search);
      const decisions = location.pathname === "/activite" && !params.has("voir") && params.get("onglet") === "choix";
      selection(decisions ? suivi : canevas);
      window.VUES.cap.monter(sous, donnees, outils, { tete, suivi, decisions, saisie,
        selectionSuivi: visible => {
          selection(visible ? suivi : canevas);
          retenirOnglet(visible ? "choix" : "");
        } });
      this.maj = (nouveau) => {
        if (JSON.stringify(nouveau.micro_apps) !== JSON.stringify(donnees?.micro_apps)) {
          toile.sites = raccourcis(nouveau.micro_apps);
          toile.actualiser?.();
        }
        donnees = nouveau;
      };
      this._fin = () => window.VUES.cap.demonter();
    },
    demonter() { if (this._fin) this._fin(); this._fin = null; this.maj = null; },
  };
})();
