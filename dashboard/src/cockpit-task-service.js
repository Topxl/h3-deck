function createCockpitTaskService({ fetchJSON }) {
  const endpoint = COCKPIT_API + "/tasks";
  function jobView(job) {
    return {
      id: job.id,
      nom: job.name || job.id,
      horaire: job.schedule_display || job.schedule?.display || job.schedule?.expression || job.schedule,
      horaire_source: job.schedule?.expr || job.schedule?.expression || job.schedule?.run_at
        || (job.schedule?.minutes ? String(job.schedule.minutes) + "m" : job.schedule?.display || job.schedule_display),
      instruction: job.prompt || "",
      repertoire: job.workdir || "",
      actif: job.enabled !== false,
      prochain: job.next_run_at,
      dernier: job.last_run_at,
      dernier_etat: job.last_status,
      etat: job.state,
      declenchement_manque: Boolean(job.last_fire_error),
      script_seul: Boolean(job.no_agent),
      modele: job.model,
    };
  }

  return {
    async request({ path, action, body, signal }) {
      if (path !== "/api/cron") return;
      const id = typeof body?.id === "string" && body.id.length <= 150 ? encodeURIComponent(body.id) : "";
      const taskUrl = endpoint + "/" + id;
      const send = (url, method, payload) => fetchJSON(url, {
        method, signal,
        ...(payload && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }),
      });
      if (action === "liste") {
        const jobs = await fetchJSON(endpoint, { signal });
        if (!Array.isArray(jobs)) throw new Error("The Hermes task list is unavailable.");
        return { taches: jobs.filter(job => job.id && job.id !== "unknown").map(jobView) };
      }
      if (action === "creer" || (id && action === "modifier")) {
        const values = { name: body.nom, schedule: body.horaire, prompt: body.instruction };
        if (body.request_id !== undefined) values.request_id = body.request_id;
        if (body.repertoire !== undefined) values.workdir = body.repertoire || "";
        const result = await send(action === "creer" ? endpoint : taskUrl, action === "creer" ? "POST" : "PUT", values);
        return { tache: jobView(result) };
      }
      if (id && action === "historique") return fetchJSON(taskUrl + "/runs", { signal });
      const operation = { suspendre: "pause", reprendre: "resume", lancer: "trigger" }[action];
      if (id && typeof operation === "string") return { tache: jobView(await send(taskUrl + "/" + operation, "POST")) };
    },
  };
}
