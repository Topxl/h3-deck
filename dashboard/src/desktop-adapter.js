import * as DesktopReact from "react";
import {
  gatewayActivationEpoch, host, ROUTES_AREA, SIDEBAR_NAV_AREA, useGatewayActivationEpoch,
  useValue,
} from "@hermes/plugin-sdk";

let desktopContext;

function desktopPath(path) {
  const url = new URL(path, window.location.origin);
  if (url.origin !== window.location.origin) throw new Error("Invalid H3 Deck endpoint");
  const plugin = "/api/plugins/hermes-qg/";
  let endpoint;
  const pluginRoute = url.pathname.startsWith(plugin) ? url.pathname.slice(plugin.length) : "";
  if (["projects", "canvas", "ideas", "health", "doctor", "voice", "voice/speak", "usage", "model/options", "chat-drafts", "chat-media", "chat-media-messages", "tasks"].includes(pluginRoute)
    || /^tasks\/[^/]+(?:\/(?:runs|pause|resume|trigger))?$/.test(pluginRoute)) endpoint = "/" + pluginRoute;
  else if (url.pathname === "/api/analytics/usage") endpoint = "/usage";
  else if (url.pathname === "/api/chat/workspaces") endpoint = "/workspaces";
  else if (["/api/model/options", "/api/model/info", "/api/model/set"].includes(url.pathname)) endpoint = url.pathname.slice(4);
  else if (url.pathname === "/api/sessions" || url.pathname === "/api/sessions/search"
    || /^\/api\/sessions\/[^/]+(?:\/(?:messages|mutation-snapshot))?$/.test(url.pathname)) endpoint = url.pathname.slice(4);
  else throw new Error("Unsupported H3 Deck endpoint");
  // The desktop host supplies the authenticated agent scope to ctx.rest.
  url.searchParams.delete("profile");
  return endpoint + url.search;
}

function captureDesktopRequest() {
  const epoch = gatewayActivationEpoch();
  return async (method, params) => {
    if (epoch !== gatewayActivationEpoch()) throw new Error("Hermes gateway changed");
    try {
      const result = await host.request(method, params);
      if (epoch !== gatewayActivationEpoch()) throw new Error("Hermes gateway changed");
      return result;
    } catch (error) {
      if (error?.name === "JsonRpcGatewayError") error.rpcError = true;
      throw error;
    }
  };
}

const SDK = {
  React: DesktopReact,
  qgDesktop: true,
  qgProfile: () => host.state.profile.get(),
  async fetchJSON(path, init = {}) {
    init.signal?.throwIfAborted();
    const data = await desktopContext.rest(desktopPath(path), {
      method: init.method, body: init.body == null ? undefined : JSON.parse(init.body),
    });
    init.signal?.throwIfAborted();
    return data;
  },
  qgCaptureRequest: captureDesktopRequest,
  qgSubmitRequest: (method, params) => captureDesktopRequest()(method, params),
  qgListenEvents(onEvent, onDisconnect) {
    const unsubscribe = desktopContext.onEvent("*", onEvent);
    const detachGateway = host.state.gateway.listen((state, previous) => {
      if (previous === "open" && state !== "open") onDisconnect?.();
    });
    return () => {
      unsubscribe();
      detachGateway();
    };
  },
  qgOpenNativeChat: ({ profile, sessionId }) => sessionId
    ? host.openSession(sessionId, { profile: profile || undefined }) : host.newChat(profile || undefined),
};

function DesktopQG() {
  const profile = useValue(host.state.profile);
  const epoch = useGatewayActivationEpoch();
  return DesktopReact.createElement(DesktopReact.Fragment, null,
    DesktopReact.createElement("style", null, QG_DESKTOP_CSS),
    DesktopReact.createElement(QgApp, { key: `${profile}:${epoch}` }));
}

function resumeInstalledWebapp() {
  if (window.__HERMES_UI_SURFACE__ !== "webapp") return;
  const url = new URL(window.location.href);
  if (url.searchParams.get("qg-launch") !== "1") return;
  url.searchParams.delete("qg-launch");
  window.history.replaceState(window.history.state, "", url);
  // A cold Webapp can discard an unknown hash before loading plugin routes.
  if (url.hash !== "#/qg") window.location.replace("#/qg");
}

export default {
  id: "hermes-qg",
  name: "H3 Deck",
  description: "Project activity, conversations and model spend",
  register(context) {
    desktopContext = context;
    context.registerMany([
      { id: "workspace", area: ROUTES_AREA, data: { path: "/qg" }, render: () => DesktopReact.createElement(DesktopQG) },
      { id: "navigation", area: SIDEBAR_NAV_AREA, data: { path: "/qg", label: "H3 Deck", codicon: "project" } },
    ]);
    window.setTimeout(resumeInstalledWebapp, 0);
  },
};
