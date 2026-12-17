// Surf i18n (es-ES) for the main process — loaded by intercept.js before index.jsc (patch 10 loader).
// Translates native menus (app menu, context menus) and native dialogs at runtime; the strings live in
// V8 bytecode and can't be edited as text. Never throws: any failure leaves the original English.
// Language: <userData>/surf-fixes-ui.json {language:"es"|"en"} (default: the system language, see lib/ui-lang.js), the same file/IPC as patch 30's
// 31-ui-tweaks.js. "en" leaves Surf's own English untouched. Menus pick up a change on the next build/restart.
"use strict";
const path = require("path");
const fs = require("fs");
const electron = require("electron");
const { app, Menu, dialog, ipcMain, session, webContents } = electron;

let DICT = {};
try { DICT = JSON.parse(fs.readFileSync(path.join(__dirname, "60-i18n-main.json"), "utf8")); } catch (e) {
  console.error("[i18n] no main dictionary:", e && e.message);
}

// ---- language setting
const UI_FILE = () => path.join(app.getPath("userData"), "surf-fixes-ui.json");
const { uiLang } = require("./lib/ui-lang.js");
let langCache = { at: 0, v: "en" };
function readUi() { try { return JSON.parse(fs.readFileSync(UI_FILE(), "utf8")) || {}; } catch (_) { return {}; } }
function lang() {
  const now = Date.now();
  if (now - langCache.at > 1000) langCache = { at: now, v: uiLang(readUi()) };
  return langCache.v;
}
ipcMain.on("surf-fixes:i18n:lang", (e) => { langCache.at = 0; e.returnValue = lang(); });
// After the language changed: reload Surf's own pages (main window, settings, …) — websites are left alone.
ipcMain.on("surf-fixes:i18n:reload-all", () => {
  langCache.at = 0;
  for (const wc of webContents.getAllWebContents()) {
    try {
      if (wc.isDestroyed()) continue;
      const u = wc.getURL();
      if (/^file:/i.test(u) && /\/out\/renderer\/[^/]+\.html/i.test(u)) wc.reload();
    } catch (_) {}
  }
});

// Fallback owner of the shared settings file when patch 30 (31-ui-tweaks.js) is not installed.
// 31 loads first (sorted) and registers these channels; a second ipcMain.handle throws and we keep 31's.
for (const [ch, fn] of [
  ["surf-fixes:ui:get", () => { const u = readUi(); return { ...u, language: uiLang(u) }; }],
  ["surf-fixes:ui:set", (_e, patch) => {
    const st = { ...readUi() };
    if (patch && (patch.language === "es" || patch.language === "en")) st.language = patch.language;
    try { const f = UI_FILE(); fs.writeFileSync(f + ".tmp", JSON.stringify(st, null, 2)); fs.renameSync(f + ".tmp", f); } catch (err) { console.error("[i18n] save failed", err && err.message); }
    for (const wc of webContents.getAllWebContents()) { try { if (!wc.isDestroyed()) wc.send("surf-fixes:ui:changed", { ...st, language: uiLang(st) }); } catch (_) {} }
    return { ...st, language: uiLang(st) };
  }],
]) { try { ipcMain.handle(ch, fn); } catch (_) { /* already provided by patch 30 */ } }

// Preload that hands the language to out/renderer/surf-i18n.js before the app renders.
const PRELOAD = path.join(__dirname, "preload", "i18n-preload.js");
const preloaded = new WeakSet();
function addPreload(ses) {
  if (!ses || preloaded.has(ses)) return;
  preloaded.add(ses);
  try {
    if (typeof ses.registerPreloadScript === "function") ses.registerPreloadScript({ type: "frame", id: "surf-fixes-i18n", filePath: PRELOAD });
    else ses.setPreloads([...ses.getPreloads(), PRELOAD]);
  } catch (err) { console.error("[i18n] could not register preload", err && err.message); }
}
app.on("session-created", addPreload);
app.whenReady().then(() => addPreload(session.defaultSession));
const norm = (s) => s.replace(/\s+/g, " ").trim();
const PREFIX = Object.keys(DICT).filter((k) => k.split(" ").length >= 3).sort((a, b) => b.length - a.length);

// Electron's built-in role labels are hardcoded English.
const ROLE_ES = {
  undo: "Deshacer", redo: "Rehacer", cut: "Cortar", copy: "Copiar", paste: "Pegar",
  pasteandmatchstyle: "Pegar con el mismo estilo", delete: "Borrar", selectall: "Seleccionar todo",
  reload: "Recargar", forcereload: "Forzar recarga", toggledevtools: "Herramientas de desarrollo",
  resetzoom: "Tamaño real", zoomin: "Ampliar", zoomout: "Reducir", togglefullscreen: "Pantalla completa",
  window: "Ventana", minimize: "Minimizar", close: "Cerrar", help: "Ayuda", about: "Acerca de Surf",
  services: "Servicios", hide: "Ocultar Surf", hideothers: "Ocultar otros", unhide: "Mostrar todo",
  quit: "Salir de Surf", editmenu: "Edición", viewmenu: "Ver", windowmenu: "Ventana", filemenu: "Archivo",
  zoom: "Zoom", front: "Traer todo al frente", togglespellchecker: "Corrector ortográfico",
};

function t(s) {
  if (typeof s !== "string" || !s || lang() !== "es") return s;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  const core = m[2];
  const plain = core.replace(/&(?!&)/g, ""); // Windows mnemonic markers ("Cop&y Image")
  const n = norm(plain);
  let out = DICT[n];
  if (out === undefined) {
    for (const k of PREFIX) {
      if (n.length > k.length && n.startsWith(k) && /[\s"“'(:]/.test(n.charAt(k.length))) { out = DICT[k] + n.slice(k.length); break; }
    }
  }
  if (out === undefined) {
    const sg = /^Search (Google|Perplexity|Bing|DuckDuckGo) for (.+)$/i.exec(n);
    if (sg) out = "Buscar en " + sg[1] + ": " + sg[2];
  }
  return out === undefined ? s : m[1] + out + m[3];
}

function trTemplate(items, depth) {
  if (!Array.isArray(items) || depth > 8 || lang() !== "es") return items;
  for (const it of items) {
    if (!it || typeof it !== "object" || it instanceof electron.MenuItem) continue;
    try {
      if (typeof it.label === "string") it.label = t(it.label);
      else if (it.role && ROLE_ES[String(it.role).toLowerCase()]) it.label = ROLE_ES[String(it.role).toLowerCase()];
      if (typeof it.sublabel === "string") it.sublabel = t(it.sublabel);
      if (typeof it.toolTip === "string") it.toolTip = t(it.toolTip);
      if (Array.isArray(it.submenu)) trTemplate(it.submenu, depth + 1);
    } catch (_) {}
  }
  return items;
}

try {
  const origBuild = Menu.buildFromTemplate.bind(Menu);
  Menu.buildFromTemplate = function (template) {
    try { trTemplate(template, 0); } catch (_) {}
    return origBuild(template);
  };
  for (const fn of ["append", "insert"]) {
    const orig = Menu.prototype[fn];
    Menu.prototype[fn] = function (...args) {
      const item = args[args.length - 1];
      try { if (item && typeof item.label === "string") item.label = t(item.label); } catch (_) {}
      return orig.apply(this, args);
    };
  }
} catch (e) { console.error("[i18n] menu hook failed:", e && e.message); }

function trBoxOpts(o) {
  if (!o || typeof o !== "object") return o;
  const c = { ...o };
  for (const k of ["title", "message", "detail", "checkboxLabel"]) if (typeof c[k] === "string") c[k] = t(c[k]);
  if (Array.isArray(c.buttons)) c.buttons = c.buttons.map((b) => t(b));
  return c;
}
try {
  for (const fn of ["showMessageBox", "showMessageBoxSync"]) {
    const orig = dialog[fn].bind(dialog);
    dialog[fn] = function (...args) {
      const i = args.length > 1 && args[0] && typeof args[0] === "object" && !("message" in args[0]) ? 1 : 0;
      args[i] = trBoxOpts(args[i]);
      return orig(...args);
    };
  }
  const origErr = dialog.showErrorBox.bind(dialog);
  dialog.showErrorBox = (title, content) => origErr(t(title), t(content));
} catch (e) { console.error("[i18n] dialog hook failed:", e && e.message); }

// Spell check in Spanish too (keeps whatever languages Surf already set).
app.on("session-created", (ses) => {
  setTimeout(() => {
    if (lang() !== "es") return;
    try {
      const cur = ses.getSpellCheckerLanguages ? ses.getSpellCheckerLanguages() : [];
      const avail = ses.availableSpellCheckerLanguages || [];
      const want = avail.includes("es-ES") ? "es-ES" : avail.includes("es") ? "es" : null;
      if (want && !cur.includes(want)) ses.setSpellCheckerLanguages([...cur, want].slice(0, 3));
    } catch (_) {}
  }, 0);
});

module.exports = { t };
