(() => {
  const { el } = window.COMMUN;
  async function request(action, settings) {
    const response = await fetch("/api/qg-notifications", {
      method: "POST", body: JSON.stringify({ action, ...settings }),
    });
    if (!response.ok) throw new Error("Notification settings are unavailable.");
    return response.json();
  }

  window.QG_NOTIFICATIONS = {
    async mount(zone) {
      const section = el("section", "rb-pan");
      section.dataset.bloc = "Notifications";
      const title = el("h2", "ui-maitre", "Notifications");
      const status = el("p", "rb-note");
      status.setAttribute("role", "status");
      section.append(title, status);
      zone.append(section);
      try {
        const settings = await request("read");
        if (!section.isConnected) return;
        if (!settings.available || typeof Notification !== "function") {
          status.textContent = "Notifications are unavailable here.";
          return;
        }
        const enabled = document.createElement("input");
        enabled.type = "checkbox";
        enabled.checked = settings.enabled && Notification.permission === "granted";
        const label = el("label", "", " Notify me when a reply arrives in the background");
        label.prepend(enabled);
        const quiet = el("fieldset", "tc-detail");
        quiet.dataset.bloc = "Quiet hours";
        quiet.append(el("legend", "", "Quiet hours"));
        const times = ["start", "end"].map((name, index) => {
          const time = document.createElement("input");
          time.type = "time";
          time.value = settings[name];
          const field = el("label", "", index ? " End " : " Start ");
          field.append(time);
          quiet.append(field);
          return time;
        });
        async function save(ask) {
          if (ask && enabled.checked) {
            try { enabled.checked = (await Notification.requestPermission()) === "granted"; }
            catch { enabled.checked = false; }
          }
          try {
            await request("save", { enabled: enabled.checked, start: times[0].value, end: times[1].value });
            status.textContent = ask && !enabled.checked && Notification.permission === "denied"
              ? "The browser is blocking notifications." : "Saved on this device.";
          } catch (error) { status.textContent = error.message; }
        }
        enabled.onchange = () => save(true);
        for (const time of times) time.onchange = () => save(false);
        section.append(label, quiet);
      } catch (error) { status.textContent = error.message; }
    },
  };
})();
