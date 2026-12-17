"use strict";
// [surf-fix 40] Startup compaction of the renderer IndexedDB (origin file://, partition persist:surf-app-session).
//
// Why: Surf rewrote the whole tab record (with an ever-growing historyStackIds array, also used as an index key)
// on every navigation. Chromium's LevelDB never reclaimed the old versions, so ~1 MB of live data ended up as
// 700+ MB on disk and a 65 MB MANIFEST that is replayed on every launch.
//
// How: if the LevelDB folder is bigger than THRESHOLD when the app becomes ready, Surf's own `ready` work is held
// back while a hidden worker page (same partition + file:// origin) exports every database of the origin into
// memory, the export is written to %APPDATA%\Surf\backups, the origin's IndexedDB is wiped with
// session.clearStorageData, and everything is re-imported and verified. Only then does Surf start.
// A marker file makes an interrupted run restore from the backup on the next launch.
const { app, ipcMain, session, WebContentsView } = require("electron");
const fs = require("fs");
const path = require("path");
const v8 = require("v8");

const PARTITION = "persist:surf-app-session";
const ORIGIN = "file://";
const THRESHOLD = (Number(process.env.SURF_IDB_COMPACT_MB) || 150) * 1024 * 1024;
const EXPORT_TIMEOUT = 45000; // before anything is deleted: give up and start normally
const IMPORT_TIMEOUT = 120000; // after the wipe: wait longer, the marker covers a failure
const KEEP_BACKUPS = 3;
const MAX_RESTORE_ATTEMPTS = 3;

const log = (...a) => { try { console.log("[surf-fix:idb]", ...a); } catch (_) {} };

function dirSize(dir) {
  let total = 0;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return 0; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try { total += e.isDirectory() ? dirSize(p) : fs.statSync(p).size; } catch (_) {}
  }
  return total;
}

function writeFileDurable(file, data) {
  const tmp = file + ".tmp";
  const fd = fs.openSync(tmp, "w");
  try { fs.writeSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

function pruneBackups(dir) {
  try {
    const files = fs.readdirSync(dir).filter((f) => /^idb-\d+\.v8$/.test(f)).sort();
    for (const f of files.slice(0, Math.max(0, files.length - KEEP_BACKUPS))) fs.rmSync(path.join(dir, f), { force: true });
  } catch (_) {}
}

// ---- gate: hold Surf's whenReady()/'ready' work until compaction finished -------------------------------------
const origWhenReady = app.whenReady.bind(app);
let gateDone = false;
let releaseGate;
const gate = new Promise((r) => { releaseGate = r; });
app.whenReady = () => gate.then(() => origWhenReady());
for (const m of ["on", "once", "addListener", "prependListener", "prependOnceListener"]) {
  const orig = app[m].bind(app);
  app[m] = function (ev, fn) {
    if (ev === "ready" && typeof fn === "function" && !gateDone) {
      return orig(ev, function (...args) { gate.then(() => fn.apply(this, args)); });
    }
    return orig(ev, fn);
  };
}

origWhenReady()
  .then(() => run())
  .catch((e) => log("error", (e && e.stack) || e))
  .finally(() => { gateDone = true; releaseGate(); });

// ---- worker ----------------------------------------------------------------------------------------------------
async function run() {
  const userData = app.getPath("userData");
  const leveldb = path.join(userData, "Partitions", "surf-app-session", "IndexedDB", "file__0.indexeddb.leveldb");
  const backups = path.join(userData, "backups");
  const marker = path.join(backups, "idb-compact-pending.json");

  let pending = null;
  try { pending = JSON.parse(fs.readFileSync(marker, "utf8")); } catch (_) {}
  if (pending && (pending.attempts || 0) >= MAX_RESTORE_ATTEMPTS) {
    log("restore gave up after", pending.attempts, "attempts; backup kept at", pending.backup);
    try { fs.renameSync(marker, marker + ".failed"); } catch (_) {}
    pending = null;
  }

  const before = dirSize(leveldb);
  if (!pending && before < THRESHOLD) return;
  log(pending ? "restoring interrupted compaction from " + pending.backup : "IndexedDB is " + (before / 1048576).toFixed(0) + " MB, compacting");

  fs.mkdirSync(backups, { recursive: true });
  const ses = session.fromPartition(PARTITION);
  const token = Math.random().toString(36).slice(2);
  let wiped = false;
  let backupFile = pending ? pending.backup : path.join(backups, "idb-" + Date.now() + ".v8");

  const wipe = async () => {
    await ses.clearStorageData({ origin: ORIGIN, storages: ["indexdb"] });
    wiped = true;
  };

  const handlers = {
    start: async () => {
      if (!pending) return { mode: "compact" };
      writeFileDurable(marker, JSON.stringify({ ...pending, attempts: (pending.attempts || 0) + 1 }));
      const data = v8.deserialize(fs.readFileSync(backupFile));
      await wipe();
      return { mode: "restore", data };
    },
    exported: async (_e, data) => {
      writeFileDurable(backupFile, v8.serialize(data));
      writeFileDurable(marker, JSON.stringify({ backup: backupFile, attempts: 0, at: new Date().toISOString() }));
      await wipe();
      return { ok: true };
    },
  };
  const result = new Promise((resolve) => {
    handlers.done = async (_e, r) => { resolve(r); return true; };
  });
  for (const k of Object.keys(handlers)) ipcMain.handle("surf-idb-" + token + ":" + k, handlers[k]);

  let view = null;
  try {
    view = new WebContentsView({
      webPreferences: {
        partition: PARTITION,
        preload: path.join(__dirname, "idb-compact", "preload.js"),
        additionalArguments: ["--surf-idb-token=" + token],
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });
    await view.webContents.loadFile(path.join(__dirname, "idb-compact", "page.html"));

    let r;
    const started = Date.now();
    while (true) {
      const limit = wiped ? IMPORT_TIMEOUT : EXPORT_TIMEOUT;
      r = await Promise.race([result, new Promise((res) => setTimeout(() => res(null), 1000))]);
      if (r) break;
      if (Date.now() - started > limit) { r = { ok: false, error: "timeout", phase: wiped ? "import" : "export" }; break; }
    }

    if (r.ok) {
      try { fs.rmSync(marker, { force: true }); } catch (_) {}
      pruneBackups(backups);
      log("done:", JSON.stringify(r.stats), "| leveldb", (before / 1048576).toFixed(1), "MB ->", (dirSize(leveldb) / 1048576).toFixed(1), "MB");
    } else if (!wiped) {
      try { fs.rmSync(marker, { force: true }); } catch (_) {}
      log("aborted before wiping, nothing changed:", r.error);
    } else {
      log("FAILED after wipe (" + r.error + "); will restore from", backupFile, "on next start");
    }
  } finally {
    for (const k of Object.keys(handlers)) ipcMain.removeHandler("surf-idb-" + token + ":" + k);
    try { view && view.webContents.close(); } catch (_) {}
  }
}
