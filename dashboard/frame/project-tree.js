(() => {
  "use strict";
  const windows = window.QG_FENETRES;
  const id = "arbre-hermes";
  const label = "Project tree";
  const states = { actif: "In progress", archive: "Archived", clos: "Closed", ouvert: "Open" };
  const dates = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

  async function request(body, signal) {
    const response = await fetch("/api/cap", { method: "POST", body: JSON.stringify(body), signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.erreur || "Hermes is unavailable.");
    return data;
  }

  function el(tag, text, attributes = {}) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
  }

  function link(text, href) {
    const node = el("a", text, { href, class: "ui-btn calme" });
    if (href.startsWith("#lanceur/")) node.addEventListener("click", event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      window.COCKPIT.aller("lanceur", { conversation: href.slice(9) });
    });
    return node;
  }

  function conversation(row, project, signal) {
    const detail = el("details", "", { class: "hqg-tree-conversation" });
    const line = el("summary", row.titre);
    const date = new Date(row.date * 1000);
    const meta = [states[row.etat], row.branche, row.modele, row.date > 0 && Number.isFinite(+date) ? dates.format(date) : ""].filter(Boolean);
    line.append(el("small", meta.join(" · "), { "data-state": row.etat }));
    const evidence = el("p", "", { role: "status", class: "hqg-tree-result" });
    const read = windows.bouton("Latest reply", async () => {
      read.disabled = true;
      evidence.textContent = "Loading…";
      try {
        const data = await request({ action: "lire_resultat_hermes", projet: project, conversation: row.id }, signal);
        evidence.textContent = data.texte || "Hermes has not replied to the last message.";
        if (data.tronque) evidence.append("\n\nRead the rest in the conversation.");
      } catch (error) {
        if (!signal.aborted) evidence.textContent = error.message;
      } finally {
        read.disabled = false;
      }
    });
    const actions = el("div", "", { class: "hqg-tree-actions" });
    actions.append(link("Open in Chat", "#lanceur/" + encodeURIComponent(row.id)), read);
    detail.append(line, actions, evidence);
    return detail;
  }

  function conversations(rows, project, signal) {
    const forest = new Map(rows.map(row => [row.id, { row, children: [] }]));
    const roots = new Map();
    for (const node of forest.values()) {
      const seen = new Set([node.row.id]);
      let ancestor = node.row.parent;
      while (ancestor && forest.has(ancestor) && !seen.has(ancestor)) {
        seen.add(ancestor);
        ancestor = forest.get(ancestor).row.parent;
      }
      if (forest.has(node.row.parent) && !seen.has(ancestor)) {
        forest.get(node.row.parent).children.push(node);
      } else {
        const branch = node.row.branche || "No Git branch";
        if (!roots.has(branch)) roots.set(branch, []);
        roots.get(branch).push(node);
      }
    }
    const fragment = document.createDocumentFragment();
    function draw(nodes, depth = 0) {
      const list = el("ul", "", { class: "hqg-tree-nodes" });
      for (const { row, children } of nodes) {
        const item = el("li");
        item.append(conversation(row, project, signal));
        if (children.length) item.append(draw(children, depth + 1));
        list.append(item);
      }
      if (depth > 3) list.classList.add("hqg-tree-no-indent");
      return list;
    }
    for (const [name, nodes] of roots) {
      const branch = el("details", "", { class: "hqg-tree-branch" });
      branch.open = roots.size === 1 || nodes.some(({ row }) => row.etat === "actif");
      branch.append(el("summary", name), draw(nodes));
      fragment.append(branch);
    }
    return fragment;
  }

  function related(data, select, signal) {
    const zone = el("section", "", { class: "hqg-tree-related" });
    const { projet, catalogue } = data;
    const logged = catalogue.find(item => item.id === projet.parent);
    const children = catalogue.filter(item => item.parent === projet.id);
    const options = new Map(catalogue.map(item => [item.id, item]));
    const reachesCurrent = item => {
      const seen = new Set();
      for (let cursor = item; cursor && !seen.has(cursor.id); cursor = options.get(cursor.parent)) {
        if (cursor.id === projet.id) return true;
        seen.add(cursor.id);
      }
      return false;
    };
    if (logged) zone.append(windows.bouton("Parent project · " + logged.nom, () => select(logged.id)));
    for (const item of children) zone.append(windows.bouton(item.nom, () => select(item.id)));
    const editing = el("details");
    editing.append(el("summary", "Change parent project"));
    const field = el("select", "", { "aria-label": "Parent project" });
    field.add(new Option("No parent project", ""));
    for (const item of catalogue.filter(item => !reachesCurrent(item)).sort((a, b) => a.nom.localeCompare(b.nom))) {
      field.add(new Option(item.nom, item.id));
    }
    field.value = logged?.id || "";
    const message = el("p", "", { role: "status" });
    const confirm = windows.bouton("Save", async () => {
      confirm.disabled = true;
      try {
        await request({ action: "regler_projet", projet: projet.id, parent: field.value || null }, signal);
        window.dispatchEvent(new Event("hqg-projects-change"));
        select(projet.id, true);
      } catch (error) {
        if (!signal.aborted) message.textContent = error.message;
      } finally {
        confirm.disabled = false;
      }
    });
    const actions = el("div", "", { class: "hqg-tree-actions" });
    actions.append(field, confirm);
    editing.append(actions, message);
    zone.append(editing);
    return zone;
  }

  windows.definir(id, windows.dessins.arbre, (host, parent, center) => windows.creer(host, parent, center, {
    id, nom: label, icone: windows.dessins.arbre, rang: 0, rangement: windows.rangement("qg.hermes."),
    dimensions: (width, height) => ({ w: Math.max(304, Math.min(580, width - 32)), h: Math.max(300, Math.min(540, height - 112)) }),
    contenu(windowState) {
      const { corps, etat, enregistrer } = windowState;
      corps.classList.add("hqg-project-tree");
      let controller;
      let current;

      function display({ projet, conversations: rows, catalogue }, signal) {
        const title = el("h2", projet.nom);
        const links = el("div", "", { class: "hqg-tree-actions" });
        if (projet.repertoire) links.append(link("New conversation", "#lanceur/projet:" + encodeURIComponent(projet.id)));
        if (projet.url) links.append(link("Open app", projet.url));
        const notes = el("dl");
        for (const [key, content] of [["Goal", projet.objectif], ["Next step", projet.prochaine_etape]]) {
          if (content) notes.append(el("dt", key), el("dd", content));
        }
        const heading = el("h3", "Conversations (" + rows.length + ")");
        const search = el("input", "", { type: "search", placeholder: "Search conversations", "aria-label": "Search conversations" });
        const list = el("div", "", { class: "hqg-tree-history" });
        function draw() {
          const term = search.value.trim().toLowerCase();
          const matches = rows.filter(row => !term || [row.titre, row.branche, states[row.etat], row.modele]
            .some(value => value.toLowerCase().includes(term)));
          list.replaceChildren(matches.length ? conversations(matches, projet.id, signal)
            : el("p", term ? "No matching conversations." : "No conversations for this project."));
        }
        search.addEventListener("input", draw);
        corps.replaceChildren(title, links, notes, el("h3", "Related projects"), related({ projet, catalogue }, select, signal), heading);
        if (rows.length) corps.append(search);
        corps.append(list);
        draw();
      }

      async function select(project, force = false) {
        if (!project || (current === project && !force)) return;
        controller?.abort();
        controller = new AbortController();
        const { signal } = controller;
        current = etat.projet = project;
        enregistrer();
        corps.replaceChildren(el("p", "Loading project…", { role: "status" }));
        try {
          const data = await request({ action: "lire_arbre_hermes", projet: project }, signal);
          if (!signal.aborted) display(data, signal);
        } catch (error) {
          if (!signal.aborted) corps.replaceChildren(el("p", error.message, { role: "alert" }),
            windows.bouton("Try again", () => select(project, true)));
        }
      }

      return { remplir: () => select(etat.projet), selectionner: project => select(project, true), demonter: () => controller?.abort() };
    },
  }));
  window.QG_PROJETS_HERMES = { ouvrir: project => windows.ouvrir(id, project) };
})();
