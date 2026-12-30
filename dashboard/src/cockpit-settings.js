function createCockpitSettings({ fetchJSON, storage }) {
  const periods = [7, 30, 90];
  const rates = ["-25%", "+0%", "+25%", "+50%", "+75%", "+100%"];
  const modelSeparator = " · ";
  const read = new Map();
  let pendingModelChange;

  function cached(key, loader) {
    const current = read.get(key);
    if (current && Date.now() < current.expires) return current.promise;
    const entry = { expires: Date.now() + 30_000 };
    entry.promise = loader().catch(error => {
      if (read.get(key) === entry) read.delete(key);
      throw error;
    });
    read.set(key, entry);
    return entry.promise;
  }

  async function usage(days) {
    if (!periods.includes(days)) throw new Error("That date range is unavailable.");
    const result = await cached("usage:" + days, () => fetchJSON(COCKPIT_API + "/usage?days=" + days));
    if (!result?.totals || !Array.isArray(result.daily) || !Array.isArray(result.by_model)) {
      throw new Error("The Hermes usage report is incomplete.");
    }
    if (Array.isArray(result.by_routine) && result.by_routine.some(row => row.job_id)) {
      const jobs = await fetchJSON(COCKPIT_API + "/tasks").catch(() => []);
      if (Array.isArray(jobs)) {
        const names = new Map(jobs.map(job => [job.id, job.name]));
        return { ...result, by_routine: result.by_routine.map(row => ({ ...row, title: names.get(row.job_id) })) };
      }
    }
    return result;
  }

  const modelValue = (provider, model) => provider ? provider + modelSeparator + model : model;
  async function models(fresh = false) {
    if (fresh) read.delete("model-options");
    const result = await cached("model-options", () => fetchJSON("/api/model/options"));
    if (!Array.isArray(result?.providers)) throw new Error("The Hermes model list is unavailable.");
    const current = typeof result.model === "string" && result.model;
    const currentProvider = typeof result.provider === "string" && result.provider;
    const actuel = current ? modelValue(currentProvider, current) : "";
    const candidates = new Map();
    for (const provider of result.providers) {
      if (typeof provider?.slug !== "string" || !provider.slug || provider.authenticated === false) continue;
      for (const model of Array.isArray(provider.models) ? provider.models : []) {
        if (typeof model !== "string" || !model) continue;
        candidates.set(modelValue(provider.slug, model), { model, provider: provider.slug });
      }
    }
    const choix = [...new Set([actuel, ...candidates.keys()])];
    return { actuel, choix, candidates, revision: JSON.stringify(choix) };
  }

  const refus = raison => ({ ok: false, raison });
  async function chooseModel(action, body) {
    if (action === "configuration_lire") return { ok: true, contrat: 2, usages: [] };
    if (body?.ref !== "model.default") return refus("Change this setting in Hermes.");
    if (action === "configuration_ouvrir") {
      const { actuel, choix, revision } = await models();
      return { ok: true, actuel, choix, revision };
    }
    if (action === "configuration_prevoir") {
      const { candidates, revision } = await models(true);
      const assignment = candidates.get(body.valeur);
      if (body.revision !== revision || !assignment) return refus("The model list changed. Try again.");
      const accord = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
      pendingModelChange = { accord, revision, assignment, expires: Date.now() + 30_000 };
      return { ok: true, accord };
    }
    if (action === "configuration_appliquer") {
      const change = pendingModelChange;
      if (!change || body.accord !== change.accord || body.confirmer !== true || Date.now() >= change.expires) {
        return refus("Your selection expired. Try again.");
      }
      pendingModelChange = undefined;
      if ((await models(true)).revision !== change.revision) return refus("The model changed. Try again.");
      const result = await fetchJSON("/api/model/set", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "main", ...change.assignment }),
      });
      if (result?.confirm_required) return refus(result.confirm_message || "Hermes needs confirmation for this model.");
      if (!result?.ok) return refus("Hermes did not confirm this change.");
      const saved = await models(true);
      return { ok: true, relu: saved.actuel, choix: saved.choix };
    }
    return undefined;
  }

  const handle = async ({ path, action, body }) => {
    if (path === "/api/cockpit/usage" && action === "usage") return usage(Number(body?.days));
    if (path === "/api/cockpit/usage" && action === "quotas") {
      return cached("quotas", async () => {
        const result = await fetchJSON(COCKPIT_API + "/model/options?picker_usage=true");
        return { providers: (result.providers || []).filter(provider => provider.authenticated !== false).map(provider => ({
          name: provider.name || provider.slug,
          pending: provider.usage_pending === true,
          windows: provider.usage?.accounts?.length
            ? provider.usage.accounts.flatMap(account => account.windows || account.usage?.windows || [])
            : provider.usage?.windows || [],
          gauges: provider.plan_usage?.gauges || [],
        })) };
      });
    }
    if (path === "/api/cockpit/parler" && action?.startsWith("configuration_")) return chooseModel(action, body);
    if (path === "/api/cockpit/cap" && ["lire_vitesse", "regler_vitesse"].includes(action)) {
      if (action === "regler_vitesse") {
        if (!rates.includes(body?.valeur)) return refus("Invalid reading speed.");
        storage.write("reading-rate", body.valeur);
      }
      const saved = storage.read("reading-rate", "+0%");
      return { ok: true, valeur: rates.includes(saved) ? saved : "+0%", choix: rates };
    }
    return undefined;
  };
  handle.loadUsage = async () => ({ usage_hermes: await usage(30) });
  return handle;
}
