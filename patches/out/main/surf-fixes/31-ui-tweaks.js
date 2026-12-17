"use strict";
// Surf patch 30 — UI tweaks: theme presets + custom CSS, collapsible top bar.
//
// State lives in <userData>/surf-fixes-ui.json (not user.json: the settings window saves its whole
// settings object on every change and would wipe keys it does not know about).
// A small preload (preload/ui-preload.js) is registered on every session; it only acts on Surf's own
// pages (file://…/out/renderer/*.html) and does nothing on websites.

const { app, ipcMain, session, webContents } = require("electron");
const fs = require("fs");
const path = require("path");

const PRELOAD = path.join(__dirname, "preload", "ui-preload.js");
const PRESETS = ["default", "oled", "contrast", "glass1", "glass", "custom"];
const { uiLang } = require("./lib/ui-lang.js");
const DEFAULTS = { youtube_norecs: false, youtube_clean: true, collapsible_topbar: false, theme_preset: "default", custom_css: "", tab_saver_minutes: 1 }; /*surf-p60, surf-fix-42*/
// "language" is only stored once the user picks one; until then it follows the system language (lib/ui-lang.js).
const withLang = (st) => ({ ...st, language: uiLang(st) });
const MAX_CSS = 256 * 1024;

let state = null;
let file = null;

function load() {
  if (state) return state;
  file = path.join(app.getPath("userData"), "surf-fixes-ui.json");
  try { state = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, "utf8")) }; } catch { state = { ...DEFAULTS }; }
  if (!PRESETS.includes(state.theme_preset)) state.theme_preset = "default"; // e.g. a removed preset
  return state;
}

function save() {
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, file);
}

function sanitize(patch) {
  const out = {};
  if (!patch || typeof patch !== "object") return out;
  if (typeof patch.collapsible_topbar === "boolean") out.collapsible_topbar = patch.collapsible_topbar;
  if (typeof patch.youtube_clean === "boolean") out.youtube_clean = patch.youtube_clean; /*surf-fix-29*/
  if (typeof patch.youtube_norecs === "boolean") out.youtube_norecs = patch.youtube_norecs; /*surf-fix-29c*/
  if (PRESETS.includes(patch.theme_preset)) out.theme_preset = patch.theme_preset;
  if (typeof patch.custom_css === "string") out.custom_css = patch.custom_css.slice(0, MAX_CSS);
  if (patch.language === "es" || patch.language === "en") out.language = patch.language; /*surf-p60*/
  if ([0, 1, 5, 15, 30, 60].includes(patch.tab_saver_minutes)) out.tab_saver_minutes = patch.tab_saver_minutes; /*surf-fix-42*/
  return out;
}

ipcMain.handle("surf-fixes:ui:get", () => withLang(load()));
ipcMain.handle("surf-fixes:ui:set", (_e, patch) => {
  load();
  Object.assign(state, sanitize(patch));
  try { save(); } catch (err) { console.error("[surf-ui] save failed", err); }
  for (const wc of webContents.getAllWebContents()) {
    try { if (!wc.isDestroyed()) wc.send("surf-fixes:ui:changed", withLang(state)); } catch {}
    applyYt(wc);
  }
  return withLang(state);
});

/* surf-fix-41: glass presets also on the Settings window, over Surf's own desktop background.
   Windows acrylic can't be used: it only shows through when the window is created with it, and Surf creates the
   Settings window in its compiled main code (wrapping the electron module to inject options broke startup).
   Instead the main window reports its desktop background (url('surf://resource/<id>?...') or a bundled asset),
   we keep a copy of that image in userData and the Settings page shows it blurred behind glass panels. */
const { pathToFileURL } = require("url");
let desktopBg = { key: "", url: "" };
function desktopBgCopy(ext) { return path.join(app.getPath("userData"), "surf-fixes-desktop-bg." + ext); }
function sniffExt(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return "jpg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (buf.slice(0, 4).toString() === "RIFF" && buf.slice(8, 12).toString() === "WEBP") return "webp";
  if (buf.slice(0, 3).toString() === "GIF") return "gif";
  if (buf.slice(4, 12).toString().startsWith("ftypavi")) return "avif";
  return null;
}
function setDesktopBg(raw) {
  try {
    if (typeof raw !== "string" || raw.length > 2048) return;
    const res = /surf:\/\/resource\/([A-Za-z0-9-]{8,64})/.exec(raw);
    if (res) {
      if (desktopBg.key === res[1] && desktopBg.url) return;
      const src = path.join(app.getPath("userData"), "sffs_backend", "resources", res[1]);
      const head = Buffer.alloc(16); const fd = fs.openSync(src, "r");
      try { fs.readSync(fd, head, 0, 16, 0); } finally { fs.closeSync(fd); }
      const ext = sniffExt(head);
      if (!ext) return;
      for (const e of ["jpg", "png", "webp", "gif", "avif"]) if (e !== ext) fs.rmSync(desktopBgCopy(e), { force: true });
      fs.copyFileSync(src, desktopBgCopy(ext));
      desktopBg = { key: res[1], url: pathToFileURL(desktopBgCopy(ext)).href + "?v=" + res[1].slice(0, 8) };
    } else {
      const asset = /url\(['"]?(file:\/\/\/[^'")]+\.(?:webp|png|jpe?g))['"]?\)/i.exec(raw); // Surf's bundled default backgrounds
      if (!asset || desktopBg.url === asset[1]) return;
      desktopBg = { key: asset[1], url: asset[1] };
    }
    fs.writeFileSync(path.join(app.getPath("userData"), "surf-fixes-desktop-bg.json"), JSON.stringify(desktopBg));
  } catch (e) { console.error("[surf-ui] desktop background", e && e.message); }
}
function getDesktopBg() {
  if (desktopBg.url) return desktopBg.url;
  try { const d = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "surf-fixes-desktop-bg.json"), "utf8")); if (d && typeof d.url === "string") desktopBg = d; } catch {}
  return desktopBg.url;
}
const fromSurfPage = (e) => { try { return /^file:\/\/\/.*\/out\/renderer\/[^/]+\.html/i.test(e.sender.getURL()); } catch { return false; } };
ipcMain.on("surf-fixes:ui:desktop-bg", (e, raw) => { if (fromSurfPage(e)) setDesktopBg(raw); });
ipcMain.handle("surf-fixes:ui:desktop-bg-get", (e) => (fromSurfPage(e) ? getDesktopBg() : ""));

const done = new WeakSet();
function addPreload(ses) {
  if (!ses || done.has(ses)) return;
  done.add(ses);
  try {
    if (typeof ses.registerPreloadScript === "function") {
      ses.registerPreloadScript({ type: "frame", id: "surf-fixes-ui", filePath: PRELOAD });
    } else {
      ses.setPreloads([...ses.getPreloads(), PRELOAD]);
    }
  } catch (err) {
    console.error("[surf-ui] could not register preload", err && err.message);
  }
}

app.on("session-created", addPreload);
app.whenReady().then(() => addPreload(session.defaultSession));

/* surf-fix-29: built-in YouTube cleaner (Shorts + Playables) */
const YT_CSS = "ytd-reel-shelf-renderer, ytd-rich-shelf-renderer[is-shorts], ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]),\nytd-rich-section-renderer:has([is-shorts]), ytd-rich-item-renderer:has(a[href^=\"/shorts/\"]), ytd-video-renderer:has(a[href^=\"/shorts/\"]),\nytd-grid-video-renderer:has(a[href^=\"/shorts/\"]), ytd-compact-video-renderer:has(a[href^=\"/shorts/\"]), yt-lockup-view-model:has(a[href^=\"/shorts/\"]),\nytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, grid-shelf-view-model:has(ytm-shorts-lockup-view-model),\ngrid-shelf-view-model:has(ytm-shorts-lockup-view-model-v2), ytd-item-section-renderer:has(> #contents > ytd-reel-shelf-renderer),\nytd-guide-entry-renderer:has(a[title=\"Shorts\"]), ytd-guide-entry-renderer:has(a[href=\"/shorts\"]), ytd-guide-entry-renderer:has(a[href^=\"/shorts/\"]),\nytd-mini-guide-entry-renderer[aria-label=\"Shorts\"], ytd-mini-guide-entry-renderer:has(a[title=\"Shorts\"]), ytd-mini-guide-entry-renderer:has(a[href^=\"/shorts\"]),\nyt-tab-shape[tab-title=\"Shorts\"], ytd-notification-renderer:has(a[href^=\"/shorts/\"]),\nyt-chip-cloud-chip-renderer:has(yt-formatted-string[title=\"Shorts\"]), yt-chip-cloud-chip-renderer:has([title=\"Shorts\"]),\nytd-rich-section-renderer:has(a[href^=\"/playables\"]), ytd-rich-shelf-renderer:has(a[href^=\"/playables\"]),\nytd-rich-item-renderer:has(a[href^=\"/playables\"]), ytd-rich-section-renderer:has(ytd-mini-game-card-view-model),\nytd-rich-shelf-renderer:has(ytd-mini-game-card-view-model), ytd-mini-game-card-view-model,\nytd-guide-entry-renderer:has(a[href^=\"/playables\"]), ytd-guide-entry-renderer:has(a[href^=\"/gaming/games\"]),\nytd-mini-guide-entry-renderer:has(a[href^=\"/playables\"]) { display: none !important; }";
const ytKeys = new WeakMap(), ytRecKeys = new WeakMap();
const YT_RECS_CSS = "ytd-browse[page-subtype=\"home\"] ytd-rich-grid-renderer, ytd-browse[page-subtype=\"home\"] ytd-feed-filter-chip-bar-renderer,\nytd-watch-flexy #related, ytd-watch-flexy ytd-watch-next-secondary-results-renderer,\n.ytp-endscreen-content, .ytp-ce-element, .ytp-autonav-endscreen-countdown-overlay, .ytp-autonav-endscreen-upnext-container,\n.ytp-fullscreen-grid, .ytp-fullscreen-grid-stills-container { display: none !important; }";
function isYt(u) { try { return /(^|\.)youtube\.com$/i.test(new URL(u).hostname); } catch { return false; } }
async function applyYt(wc) {
  try {
    if (!wc || wc.isDestroyed()) return;
    const on = load().youtube_clean !== false, url = wc.getURL();
    const key = ytKeys.get(wc);
    if (on && isYt(url)) { if (!key) ytKeys.set(wc, await wc.insertCSS(YT_CSS, { cssOrigin: "user" })); }
    else if (key) { ytKeys.delete(wc); await wc.removeInsertedCSS(key).catch(() => {}); }
    /*surf-fix-29c*/ const rk = ytRecKeys.get(wc), recs = load().youtube_norecs === true;
    if (recs && isYt(url)) { if (!rk) ytRecKeys.set(wc, await wc.insertCSS(YT_RECS_CSS, { cssOrigin: "user" })); }
    else if (rk) { ytRecKeys.delete(wc); await wc.removeInsertedCSS(rk).catch(() => {}); }
  } catch {}
}
function shortsToWatch(wc, url) {
  try {
    if (load().youtube_clean === false || !isYt(url)) return;
    const m = new URL(url).pathname.match(/^\/shorts\/([\w-]{6,})/);
    if (m) wc.loadURL("https://www.youtube.com/watch?v=" + m[1]);
  } catch {}
}
app.on("web-contents-created", (_e, wc) => {
  wc.on("dom-ready", () => { ytKeys.delete(wc); ytRecKeys.delete(wc); applyYt(wc); });
  wc.on("did-navigate", (_ev, url) => { shortsToWatch(wc, url); });
  wc.on("did-navigate-in-page", (_ev, url, isMain) => { if (isMain !== false) shortsToWatch(wc, url); });
});

/* surf-fix-34: move / maximize the window from the collapsible (overlay) top bar */
{
  const { BrowserWindow, screen } = require("electron");
  const drags = new Map();
  ipcMain.on("surf-fixes:win:toggle-max", (e) => {
    const w = BrowserWindow.fromWebContents(e.sender); if (!w) return;
    w.isMaximized() ? w.unmaximize() : w.maximize();
  });
  ipcMain.on("surf-fixes:win:drag-start", (e, p) => {
    const w = BrowserWindow.fromWebContents(e.sender); if (!w || w.isFullScreen()) return;
    const start = screen.getCursorScreenPoint();
    let b = w.getBounds();
    let off = { x: start.x - b.x, y: start.y - b.y };
    let restored = !w.isMaximized();
    const stop = () => { const d = drags.get(w.id); if (d) { clearInterval(d); drags.delete(w.id); } };
    stop();
    drags.set(w.id, setInterval(() => {
      try {
        if (w.isDestroyed()) return stop();
        const c = screen.getCursorScreenPoint();
        if (!restored) {
          if (Math.abs(c.x - start.x) < 6 && Math.abs(c.y - start.y) < 6) return;
          const ratio = (p && p.ratio) || 0.5;
          w.unmaximize(); b = w.getBounds();
          off = { x: Math.round(b.width * ratio), y: Math.min(off.y, 20) };
          restored = true;
        }
        w.setPosition(Math.round(c.x - off.x), Math.round(c.y - off.y));
      } catch (err) { stop(); }
    }, 16));
    setTimeout(stop, 60000);
    const end = () => stop();
    ipcMain.once("surf-fixes:win:drag-end", end);
    w.once("blur", end);
  });
}
