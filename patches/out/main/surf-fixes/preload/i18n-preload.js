"use strict";
// Surf patch 60 — language bridge for Surf's own pages (registered by ../60-i18n.js on every session).
// Gives out/renderer/surf-i18n.js the UI language synchronously (before the app renders) and reloads the
// page when the language changes. Does nothing on websites.
(() => {
  if (location.protocol !== "file:" || !/\/out\/renderer\/[^/]+\.html$/i.test(location.pathname)) return;
  const { ipcRenderer, contextBridge } = require("electron");
  let lang = /^es/i.test(navigator.language || "") ? "es" : "en"; // only if the IPC below fails
  try { lang = ipcRenderer.sendSync("surf-fixes:i18n:lang") === "en" ? "en" : "es"; } catch (_) {}
  const host = Object.freeze({
    lang,
    set: (l) => ipcRenderer.invoke("surf-fixes:ui:set", { language: l === "en" ? "en" : "es" })
      .then((st) => { if (st && st.language === l) ipcRenderer.send("surf-fixes:i18n:reload-all"); return !!st && st.language === l; }),
  });
  try { contextBridge.exposeInMainWorld("__surfI18nHost", host); } catch (_) {
    try { window.__surfI18nHost = host; } catch (__) {}
  }
  ipcRenderer.on("surf-fixes:ui:changed", (_e, s) => {
    if (s && (s.language === "es" || s.language === "en") && s.language !== lang) location.reload();
  });
})();
