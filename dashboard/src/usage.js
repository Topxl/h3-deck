const usageLocale = "en-US";
const usageInteger = new Intl.NumberFormat(usageLocale);
const usageCompact = new Intl.NumberFormat(usageLocale, { notation: "compact", maximumFractionDigits: 1 });
const usageDollars = new Intl.NumberFormat(usageLocale, {
  style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4,
});
const usageShortDate = new Intl.DateTimeFormat(usageLocale, { day: "numeric", month: "short", timeZone: "UTC" });
const usageLongDate = new Intl.DateTimeFormat(usageLocale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const usageDayMs = 86400000;

function usageCount(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function usageCost(value, missing = "No data") {
  const amount = usageCount(value);
  if (!amount) return missing;
  return amount < 0.0001 ? "< " + usageDollars.format(0.0001) : usageDollars.format(amount);
}

function usageModel(row) {
  const input = usageCount(row.input_tokens);
  const output = usageCount(row.output_tokens);
  return { ...row, input, output, tokens: input + output };
}

function usageCalendar(daily, days) {
  const now = new Date();
  const localDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const rows = new Map();
  for (const row of daily) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row?.day)) continue;
    const day = Date.parse(row.day + "T00:00:00Z");
    if (Number.isFinite(day)) rows.set(day, usageModel(row));
  }
  const end = Math.max(localDay, ...rows.keys());
  // The rolling window can include one partial calendar day at either edge.
  const length = rows.has(end - days * usageDayMs) ? days + 1 : days;
  return Array.from({ length }, (_, index) => {
    const date = end - (length - 1 - index) * usageDayMs;
    return { date, ...(rows.get(date) || { input: 0, output: 0, tokens: 0 }) };
  });
}

function usageTokenSplit(row) {
  const input = usageInteger.format(row.input);
  const output = usageInteger.format(row.output);
  return (input + " input · " + output + " output");
}

function UsageTimeline({ rows }) {
  const [selected, setSelected] = useState(null);
  const largest = Math.max(...rows.map(row => row.tokens));
  const selectedRow = rows.find(row => row.date === selected)
    || [...rows].reverse().find(row => row.tokens > 0)
    || rows[rows.length - 1];
  const captions = [rows[0], rows[Math.floor(rows.length / 2)], rows[rows.length - 1]];

  return h("section", { className: "hqg-usage-panel hqg-usage-timeline", "aria-labelledby": "hqg-usage-timeline-title" },
    h("h2", { id: "hqg-usage-timeline-title" }, "Daily tokens"),
    !largest
      ? h("p", { className: "hqg-usage-note" }, "No tokens in this period.")
      : h(React.Fragment, null,
        h("div", { className: "hqg-usage-chart", "aria-hidden": true },
          h("div", { className: "hqg-usage-y-axis" }, h("span", null, usageCompact.format(largest)), h("span", null, "0")),
          h("div", { className: "hqg-usage-plot" }, rows.map(row =>
            h("span", {
              key: row.date,
              className: "hqg-usage-slot" + (row.date === selectedRow.date ? " hqg-usage-slot-selected" : ""),
              title: usageLongDate.format(row.date) + " · " + usageInteger.format(row.tokens) + " tokens",
              onClick: () => setSelected(row.date),
            }, row.tokens > 0 && h("span", {
              className: "hqg-usage-bar",
              style: { height: (row.tokens * 100 / largest) + "%" },
            })))),
          h("div", { className: "hqg-usage-x-axis" }, captions.map(row =>
            h("span", { key: row.date }, usageShortDate.format(row.date))))),
        h("div", { className: "hqg-usage-day" },
          h("select", {
            "aria-label": "Inspect a day", value: selectedRow.date,
            onChange: event => setSelected(Number(event.target.value)),
          }, [...rows].reverse().map(row => h("option", { key: row.date, value: row.date }, usageLongDate.format(row.date)))),
          h("p", { className: "hqg-usage-day-total", "aria-live": "polite" },
            h("strong", null, usageInteger.format(selectedRow.tokens)), " tokens",
            h("span", null, usageTokenSplit(selectedRow))))));
}

function UsageModelTable({ models }) {
  return h("section", { className: "hqg-usage-panel hqg-usage-models", "aria-labelledby": "hqg-usage-models-title" },
    h("h2", { id: "hqg-usage-models-title" }, "By model"),
    !models.length
      ? h("p", { className: "hqg-usage-note" }, "No models in this period.")
      : h(React.Fragment, null,
        h("table", { "aria-labelledby": "hqg-usage-models-title" },
          h("thead", null, h("tr", null,
            h("th", { scope: "col" }, "Model"),
            h("th", { scope: "col" }, "Tokens"),
            h("th", { scope: "col" }, "Estimated cost"))),
          h("tbody", null, models.map(row => h("tr", { key: row.model },
            h("th", { scope: "row" }, row.model === "unknown" ? "Unknown model" : row.model),
            h("td", { title: usageTokenSplit(row) },
              usageInteger.format(row.tokens)),
            h("td", null, usageCost(row.estimated_cost, "Unknown")))))),
        h("p", { className: "hqg-usage-note" }, "Includes auxiliary calls recorded by Hermes.")));
}

function UsageView({ profile }) {
  const [days, setDays] = useState(30);
  const [retry, setRetry] = useState(0);
  const [response, setResponse] = useState(null);
  const query = new URLSearchParams({ days: String(days) });
  if (typeof profile === "string" && profile) query.set("profile", profile);
  const url = "/api/analytics/usage?" + query;
  const requestKey = url + "#" + retry;

  useEffect(() => {
    let current = true;
    SDK.fetchJSON(url).then(result => {
      if (!result?.totals || !Array.isArray(result.daily) || !Array.isArray(result.by_model)) {
        throw new Error("Incomplete usage response");
      }
      if (current) setResponse({ key: requestKey, result });
    }).catch(() => {
      if (current) setResponse({ key: requestKey, error: true });
    });
    return () => { current = false; };
  }, [url, requestKey]);

  const state = response?.key === requestKey ? response : null;
  const data = state?.result;
  const totals = data?.totals;
  const tokens = usageCount(totals?.total_input) + usageCount(totals?.total_output);
  const models = useMemo(() => (data?.by_model || [])
    .filter(row => typeof row?.model === "string" && row.model)
    .map(usageModel)
    .sort((a, b) => b.tokens - a.tokens || usageCount(b.estimated_cost) - usageCount(a.estimated_cost)), [data]);
  const rows = useMemo(() => data ? usageCalendar(data.daily, days) : [], [data, days]);
  const hasUsage = data && (tokens || usageCount(totals.total_sessions) || usageCount(totals.total_api_calls)
    || usageCount(totals.total_estimated_cost) || usageCount(totals.total_actual_cost) || models.length || rows.some(row => row.tokens));

  return h("div", { className: "hqg-usage-view", "aria-busy": !state },
    h("div", { className: "hqg-usage-toolbar" },
      h("h1", null, "Spending"),
      h("div", { className: "hqg-usage-periods", role: "group", "aria-label": "Period" },
        [7, 30, 90].map(period => h(QgButton, {
          key: period, "aria-pressed": period === days, onClick: () => setDays(period),
          label: period + " days", text: period + " d",
        })))),
    !state
      ? h("section", { className: "hqg-usage-panel hqg-usage-status", role: "status" },
        h("p", null, "Loading usage…"),
        h("div", { className: "hqg-usage-skeleton", "aria-hidden": true }, h("span"), h("span"), h("span")))
      : state.error
        ? h("section", { className: "hqg-usage-panel hqg-usage-status" },
          h("p", { role: "alert" }, "Spending data is unavailable."),
          h(QgButton, { onClick: () => setRetry(previous => previous + 1),
            label: "Retry", text: "Retry" }))
        : !hasUsage
          ? h("section", { className: "hqg-usage-panel hqg-usage-status", role: "status" },
            h("p", null, "No usage recorded in this period."))
          : h(React.Fragment, null,
            h("dl", { className: "hqg-usage-metrics" },
              h("div", null, h("dt", null, "Actual cost"),
                h("dd", { className: usageCount(totals.total_actual_cost) ? undefined : "hqg-usage-missing" }, usageCost(totals.total_actual_cost))),
              h("div", null, h("dt", null, "Estimated cost"),
                h("dd", { className: usageCount(totals.total_estimated_cost) ? undefined : "hqg-usage-missing" }, usageCost(totals.total_estimated_cost))),
              h("div", null, h("dt", null, "Session tokens"), h("dd", null, usageInteger.format(tokens)))),
            h("div", { className: "hqg-usage-content" },
              h(UsageTimeline, { key: requestKey, rows }),
              h(UsageModelTable, { models }))));
}
