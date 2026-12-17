"use strict";
// Surf fix 22 (loaded by intercept.js before index.jsc):
//  1. Web pages can open external apps again (tidal://, spotify:, discord://, mailto:...). Surf denied Electron's
//     "openExternal" permission, so OAuth redirects back to desktop apps never arrived. Now a Chrome-like prompt
//     asks first ("¿Abrir TIDAL?"), with "remember for this site".
//  2. Extension service-worker diagnostics: console output / start failures of extension workers go to main.log.
const { app, dialog, shell, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const log = (lvl, msg) => { try { (global.__surfFixes && global.__surfFixes.log || console.log)(lvl, "[surf-fixes/22] " + msg); } catch (e) {} };

// ---------- 1. external protocols ----------
const WEB = new Set(["http:", "https:", "about:", "blob:", "data:", "file:", "chrome:", "chrome-extension:", "devtools:", "surf:", "surflet:", "crx:", "ws:", "wss:"]);
const NEVER = new Set(["javascript:", "vbscript:", "ms-msdt:", "search-ms:", "search:", "ms-officecmd:", "ms-cxh:", "ms-cxh-full:", "shell:", "res:", "mk:", "hcp:", "its:", "ms-its:", "jar:"]);
const store = path.join(app.getPath("userData"), "external-protocols.json");
let remembered = {};
try { remembered = JSON.parse(fs.readFileSync(store, "utf8")) || {}; } catch (e) {}
const save = () => { try { fs.writeFileSync(store + ".tmp", JSON.stringify(remembered, null, 1)); fs.renameSync(store + ".tmp", store); } catch (e) { log("warn", "save failed: " + e.message); } };

function isExternal(url) {
  try { const p = new URL(url).protocol.toLowerCase(); return !WEB.has(p) && !NEVER.has(p) ? p : null; } catch (e) { return null; }
}
const pending = new Map(); // de-dupe bursts of the same request
async function askAndOpen(url, origin, parentWc) {
  const proto = isExternal(url);
  if (!proto) return false;
  const app_ = proto.replace(/:$/, "");
  const key = (origin || "*") + " " + proto;
  if (remembered[key] === true) { shell.openExternal(url).catch((e) => log("warn", "openExternal: " + e.message)); log("info", "opened (remembered) " + proto + " from " + origin); return true; }
  if (pending.has(key)) return pending.get(key);
  const p = (async () => {
    const win = (parentWc && BrowserWindow.fromWebContents(parentWc.hostWebContents || parentWc)) || BrowserWindow.getFocusedWindow() || undefined;
    const name = app_.charAt(0).toUpperCase() + app_.slice(1);
    const r = await dialog.showMessageBox(win, {
      type: "question", buttons: ["Abrir " + name, "Cancelar"], defaultId: 0, cancelId: 1, noLink: true,
      title: "Abrir aplicación externa", message: "¿Abrir " + name + "?",
      detail: (origin ? origin + " quiere abrir esta aplicación:\n" : "") + (url.length > 200 ? url.slice(0, 200) + "…" : url),
      checkboxLabel: origin ? "Permitir siempre que " + origin.replace(/^https?:\/\//, "") + " abra enlaces de este tipo" : undefined,
    });
    if (r.response !== 0) { log("info", "user cancelled " + proto + " from " + origin); return false; }
    if (r.checkboxChecked) { remembered[key] = true; save(); }
    await shell.openExternal(url).catch((e) => log("warn", "openExternal: " + e.message));
    log("info", "opened " + proto + " from " + origin);
    return true;
  })().finally(() => setTimeout(() => pending.delete(key), 1500));
  pending.set(key, p);
  return p;
}

function hookSession(ses) {
  if (!ses || ses.__surf22) return;
  ses.__surf22 = true;
  const orig = ses.setPermissionRequestHandler.bind(ses);
  let surfHandler = null;
  const ours = (wc, permission, callback, details) => {
    if (permission === "openExternal") {
      const url = (details && details.externalURL) || "";
      const origin = (() => { try { return new URL(details.requestingUrl || wc.getURL()).origin; } catch (e) { return ""; } })();
      if (!isExternal(url)) return callback(false);
      // we open it ourselves after asking, so Chromium's own attempt is denied to avoid opening twice
      askAndOpen(url, origin, wc).catch(() => {});
      return callback(false);
    }
    if (surfHandler) return surfHandler(wc, permission, callback, details);
    return callback(true); // Electron's default when no handler is set
  };
  ses.setPermissionRequestHandler = (h) => { surfHandler = h; return orig(ours); };
  orig(ours);
}
app.on("session-created", hookSession);

// window.open("tidal://...") and top-level navigations to custom schemes (OAuth "redirect_uri=tidal://...")
app.on("web-contents-created", (_e, wc) => {
  const origSet = wc.setWindowOpenHandler.bind(wc);
  let surfOpen = null;
  const ours = (details) => {
    if (isExternal(details.url)) {
      let origin = ""; try { origin = new URL(wc.getURL()).origin; } catch (e) {}
      askAndOpen(details.url, origin, wc).catch(() => {});
      return { action: "deny" };
    }
    return surfOpen ? surfOpen(details) : { action: "allow" };
  };
  wc.setWindowOpenHandler = (h) => { surfOpen = h; return origSet(ours); };
  origSet(ours);
  const onNav = (ev, url) => {
    const target = typeof url === "string" ? url : ev && ev.url;
    if (!isExternal(target)) return;
    ev.preventDefault();
    let origin = ""; try { origin = new URL(wc.getURL()).origin; } catch (e) {}
    askAndOpen(target, origin, wc).catch(() => {});
  };
  wc.on("will-navigate", onNav);
  wc.on("will-redirect", onNav);
});

// ---------- 2. extension service-worker diagnostics ----------
{
  const watch = (ses, label) => {
    try {
      if (ses.__surf22sw) return;
      ses.__surf22sw = true;
      const sw = ses.serviceWorkers;
      sw.on("console-message", (_e, d) => {
        const scope = d && (d.sourceUrl || d.scope || "") || "";
        if (!/^chrome-extension:/.test(scope)) return;
        const lvl = d.level >= 2 || d.level === "error" || d.level === "warning" ? "warn" : "info";
        log(lvl, "ext-sw " + scope.split("/")[2] + " [" + label + "] " + String(d.message).slice(0, 400) + (d.lineNumber ? " @" + d.lineNumber : ""));
      });
      const origStart = sw.startWorkerForScope && sw.startWorkerForScope.bind(sw);
      if (origStart && !sw.__surf22) {
        sw.__surf22 = true;
        sw.startWorkerForScope = (scope) => origStart(scope).catch((e) => { log("warn", "ext-sw start failed " + scope + " [" + label + "]: " + (e && e.message)); throw e; });
      }
    } catch (e) {}
  };
  let n = 0;
  app.on("session-created", (ses) => watch(ses, "s" + (++n)));
}
