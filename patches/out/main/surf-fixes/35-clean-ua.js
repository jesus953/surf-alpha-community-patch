"use strict";
// Surf fix 35: present a plain Chrome user agent to websites.
// Surf's UA contained "Surf/0.5.x ... Electron/3x". Proton's web app then identified itself as the Proton Mail
// *desktop* app ("windows-mail@...") and the API refused the session (Code 9200: paid plan required) -> login loop
// and the tab closed. Same engine, honest Chrome version.
//
// surf-fix-46: Google sign-in. accounts.google.com refuses embedded Chromium (Electron/CEF) even with a clean Chrome
// UA ("Es posible que el navegador o la aplicación no sean seguros"). Like other Electron browsers, Surf presents a
// Firefox ESR UA on accounts.google.com only (no Chrome client hints there either: a UA override without metadata
// sends none) and goes back to the Chrome UA as soon as the tab leaves it. Off with "google_login_ua": false in
// surf-fixes.json.
const { app } = require("electron");
const fs = require("fs");
const path = require("path");

const OS = process.platform === "linux" ? "X11; Linux x86_64" : process.platform === "darwin" ? "Macintosh; Intel Mac OS X 10_15_7" : "Windows NT 10.0; Win64; x64";
const chrome = process.versions.chrome || "138.0.0.0";
const CLEAN = `Mozilla/5.0 (${OS}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`;
const FIREFOX = `Mozilla/5.0 (${OS}; rv:140.0) Gecko/20100101 Firefox/140.0`;
const clean = (ua) => (ua ? ua.replace(/\s(Surf|Electron|horizon|desktop)\/[^\s]+/gi, "") : CLEAN);

let googleUa = true;
try {
  const cfg = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "surf-fixes.json"), "utf8"));
  if (cfg && cfg.google_login_ua === false) googleUa = false;
} catch (e) {}

const isGoogleLogin = (url) => {
  try { const u = new URL(url); return u.protocol === "https:" && u.hostname === "accounts.google.com"; } catch (e) { return false; }
};

// Firefox has no navigator.userAgentData: a small preload removes it on accounts.google.com only
const GPRELOAD = path.join(__dirname, "preload", "google-login-preload.js");
const preloaded = new WeakSet();
function addGooglePreload(ses) {
  if (!googleUa || !ses || preloaded.has(ses)) return;
  preloaded.add(ses);
  try {
    if (typeof ses.registerPreloadScript === "function") ses.registerPreloadScript({ type: "frame", id: "surf-fixes-google-login", filePath: GPRELOAD });
    else ses.setPreloads([...ses.getPreloads(), GPRELOAD]);
  } catch (e) {}
}

try { app.userAgentFallback = clean(app.userAgentFallback); } catch (e) {}
app.on("session-created", (ses) => {
  try { ses.setUserAgent(clean(ses.getUserAgent())); } catch (e) {}
  addGooglePreload(ses);
});
app.whenReady().then(() => { try { addGooglePreload(require("electron").session.defaultSession); } catch (e) {} });

// pages that set their own UA (e.g. <webview useragent>) still go through webContents
app.on("web-contents-created", (_e, wc) => {
  let chromeUa = null;   // the tab's Chrome UA, restored when it leaves Google sign-in
  let reloaded = "";     // last URL reloaded with the Firefox UA (never loop)
  try {
    const ua = wc.getUserAgent();
    if (/(Surf|Electron)\//.test(ua)) wc.setUserAgent(clean(ua));
    // Surf may assign a UA after creation (webview attribute): re-check on each navigation
    wc.on("did-start-navigation", (details, url0, inPage0, isMain0) => {
      try {
        const url = details && typeof details === "object" && "url" in details ? details.url : url0;
        const inPage = details && typeof details === "object" && "isSameDocument" in details ? details.isSameDocument : inPage0;
        const isMain = details && typeof details === "object" && "isMainFrame" in details ? details.isMainFrame : isMain0;
        let u = wc.getUserAgent();
        if (/(Surf|Electron)\//.test(u)) { u = clean(u); wc.setUserAgent(u); }
        if (!googleUa || !isMain || inPage) return;
        if (isGoogleLogin(url)) {
          if (u === FIREFOX) return;
          chromeUa = u;
          wc.setUserAgent(FIREFOX);
          // this navigation already left with the Chrome UA: load it again once with the Firefox one
          if (reloaded !== url) {
            reloaded = url;
            setImmediate(() => { try { if (!wc.isDestroyed()) wc.loadURL(url); } catch (e) {} });
          }
        } else if (u === FIREFOX) {
          wc.setUserAgent(chromeUa || CLEAN);
          reloaded = "";
        }
      } catch (e) {}
    });
  } catch (e) {}
});
