const { React } = SDK;
const { useState, useEffect, useMemo, useRef, useCallback } = React;
const h = React.createElement;

const QG_SYMBOLS = {
  activity: "M2 12h4l3-8 4 16 3-8h6",
  apps: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  canvas: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 8h4v3H7zm6 5h4v3h-4z",
  chat: "M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.8-3.7A8.5 8.5 0 1 1 21 11.5ZM8 11h8m-8 4h5",
  spend: "M3 4v16h18M7 15l4-5 4 3 6-7",
  search: "M16 10.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0Zm-1.5 4 5 5",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  close: "m6 6 12 12M18 6 6 18",
  arrow: "m9 6 6 6-6 6",
  link: "M13 4h7v7m0-7-9 9M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5",
  edit: "m14 6 4 4M4 20l4-.6L20 7.5 16.5 4 4.6 16Z",
  folder: "M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z",
  code: "m9 5-7 7 7 7m6-14 7 7-7 7",
  book: "M5 4h13v16H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm-1 12h14m-10-8h6m-6 4h4",
  spark: "M12 2l2.8 7.2L22 12l-7.2 2.8L12 22l-2.8-7.2L2 12l7.2-2.8Z",
  target: "M12 2v4m0 12v4M2 12h4m12 0h4m-3 0a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
  grip: "M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01",
  clock: "M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  globe: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c4 4 4 14 0 18-4-4-4-14 0-18Z",
};
function QgIcon({ name, size = 19 }) {
  return h("svg", {
    width: size, height: size, viewBox: "0 0 24 24", fill: "none",
    stroke: "currentColor", strokeWidth: name === "grip" ? 3.5 : 1.65,
    strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true",
  }, h("path", { d: QG_SYMBOLS[name] || QG_SYMBOLS.folder }));
}
function QgButton({ icon, label, text, className = "", ...props }) {
  return h("button", {
    type: "button", className: "hqg-button " + className,
    title: label, "aria-label": label, ...props,
  }, icon && h(QgIcon, { name: icon }), text);
}
function qgTitle(session) {
  return session.title || session.preview || "Untitled conversation";
}
function qgDate(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric",
  }).format(new Date(typeof value === "number" ? value * 1000 : value));
}
function qgUrl(value) {
  try {
    const parsed = new URL(value);
    return ["https:", "http:"].includes(parsed.protocol) && !parsed.username && !parsed.password
      ? parsed.href : "";
  } catch {
    return "";
  }
}
function qgLocal(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem("hermes-qg:" + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function qgRemember(key, value) {
  try {
    localStorage.setItem("hermes-qg:" + key, JSON.stringify(value));
  } catch {
    // Private browsing and storage limits still allow the dashboard to function.
  }
}
