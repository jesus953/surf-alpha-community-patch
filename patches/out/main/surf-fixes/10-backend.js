"use strict";
// Surf fix 10: diagnostics log, first-try startup, backend watchdog, lighter embedding model, startup cleanup.
// Runs in the main process before index.jsc. Everything is best-effort: no step may throw out of here.
// Config/state: %APPDATA%\Surf\surf-fixes.json  ->  { "config": { ... }, "state": { ... } }

const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");
const os = require("os");
const util = require("util");
const cp = require("child_process");

const T0 = Date.now();

// Test hook: run a copy of Surf against a throwaway profile.
if (process.env.SURF_USERDATA_DIR) {
  try { app.setPath("userData", process.env.SURF_USERDATA_DIR); } catch (e) {}
}

const USER_DATA = app.getPath("userData");
const BACKEND_ROOT = path.join(USER_DATA, "sffs_backend");
const FIXES_FILE = path.join(USER_DATA, "surf-fixes.json");

const DEFAULT_CONFIG = {
  embeddingModel: "english_small", // null = respect Surf's own setting
  pruneUnusedModels: true,         // delete the multilingual model cache once english is confirmed working
  backendWatchdog: true,
  backendThreads: 2,               // ONNX threads for embeddings (Surf used one per logical core: 24 spinning threads = 20-30% CPU bursts)
  backendBatchThreads: null,       // embedding batches run in parallel (RAYON_NUM_THREADS); null = auto (1-2). The installed
                                   // surf-backend.exe is patched to batches of 16 (was 256: 3.2 GB for a long transcript)
  backendCores: 0,                 // CPU affinity limit; 0 = all. Never combine with many threads (24 threads on 4 cores = 20x slower)
  backendLowPriority: true,        // below-normal priority so the UI always wins
  backendRustLog: "info,ort=warn",  // backend log level in main.log ("debug,ort=warn" to see what it did before a crash); null = off
  startupCleanup: true,
  zombieGuard: true,
  secondaryExitEarly: true,
  fastActivationCheck: true,       // answer the dead activation check locally (saves ~3.5 s per start)       // a 2nd launch (e.g. a link opened from another app) must not run Surf's init
};
const VALID_MODES = new Set(["english_small", "english_large", "multilingual_small", "multilingual_large"]);

// ---------------------------------------------------------------- config / state

let fixes = { config: {}, state: {} };
try {
  const raw = JSON.parse(fs.readFileSync(FIXES_FILE, "utf8"));
  if (raw && typeof raw === "object") fixes = { config: raw.config || {}, state: raw.state || {} };
} catch (e) {}
// v2.3: the old default "debug,ort=warn" was written into every surf-fixes.json; treat it as "use the default"
if (fixes.config.backendRustLog === "debug,ort=warn") delete fixes.config.backendRustLog;
const cfg = Object.assign({}, DEFAULT_CONFIG, fixes.config);
const state = fixes.state;

function saveFixes() {
  try {
    const tmp = FIXES_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify({ config: Object.assign({}, DEFAULT_CONFIG, fixes.config), state }, null, 2));
    fs.renameSync(tmp, FIXES_FILE);
  } catch (e) { log("warn", "could not save surf-fixes.json: " + e.message); }
}

// ---------------------------------------------------------------- persistent log (logs\main.log, 2 x 2 MB)

const LOG_DIR = path.join(USER_DATA, "logs");
const LOG_FILE = path.join(LOG_DIR, "main.log");
const LOG_OLD = path.join(LOG_DIR, "main.1.log");
const LOG_MAX = 2 * 1024 * 1024;
let logFd = null;
let logSize = 0;

function openLog() {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    try { logSize = fs.statSync(LOG_FILE).size; } catch (e) { logSize = 0; }
    logFd = fs.openSync(LOG_FILE, "a");
  } catch (e) { logFd = null; }
}

function rotateLog() {
  try { fs.closeSync(logFd); } catch (e) {}
  logFd = null;
  try { fs.rmSync(LOG_OLD, { force: true }); fs.renameSync(LOG_FILE, LOG_OLD); } catch (e) {}
  openLog();
}

function writeLog(level, msg) {
  if (logFd === null) return;
  if (msg.length > 4000) msg = msg.slice(0, 4000) + " …[truncated]";
  const line = new Date().toISOString() + " " + level.padEnd(5) + " " + msg + "\n";
  try {
    fs.writeSync(logFd, line);
    logSize += Buffer.byteLength(line);
    if (logSize > LOG_MAX) rotateLog();
  } catch (e) {}
}

function log(level, msg) { writeLog(level, "[surf-fixes] " + msg); }

openLog();
writeLog("info", "===== Surf start pid=" + process.pid + " electron=" + process.versions.electron + " argv=" + JSON.stringify(process.argv.slice(1)));

for (const level of ["log", "info", "warn", "error", "debug"]) {
  const orig = console[level];
  if (typeof orig !== "function") continue;
  console[level] = function (...args) {
    try { writeLog(level === "log" ? "info" : level, util.format(...args)); } catch (e) {}
    try { return orig.apply(console, args); } catch (e) {}
  };
}

process.on("uncaughtExceptionMonitor", (err, origin) => {
  writeLog("fatal", origin + ": " + ((err && err.stack) || err));
});

app.on("child-process-gone", (_e, d) => {
  writeLog("warn", "child-process-gone " + JSON.stringify(d));
});
app.on("render-process-gone", (_e, wc, d) => {
  let url = "";
  try { url = wc.getURL(); } catch (e) {}
  writeLog("warn", "render-process-gone " + JSON.stringify(d) + " " + url);
});

// ---------------------------------------------------------------- startup milestones ("[startup] +<ms since process start>")

const PROC_START = Date.now() - Math.round(process.uptime() * 1000);
const marks = {};
function mark(name, extra) {
  const t = Date.now() - PROC_START;
  if (!(name in marks)) marks[name] = t;
  writeLog("info", "[startup] +" + t + " ms " + name + (extra ? " " + extra : ""));
}
const TRACE_WINDOW_MS = 90000; // per-channel IPC / renderer console tracing only during the first 90 s
const tracing = () => Date.now() - PROC_START < TRACE_WINDOW_MS;

mark("surf-fixes/10 loaded");
app.on("will-finish-launching", () => mark("will-finish-launching"));
app.whenReady().then(() => mark("app ready"));

let extCount = 0;
function watchSession(ses, label) {
  const onLoaded = (_e, ext) => {
    extCount++;
    if (extCount === 1) mark("first extension loaded");
    mark("extension loaded #" + extCount, (ext && ext.name) + " [" + label + "]");
  };
  const onReady = (_e, ext) => mark("extension ready", (ext && ext.name) + " [" + label + "]");
  const target = ses.extensions && typeof ses.extensions.on === "function" ? ses.extensions : ses;
  try { target.on("extension-loaded", onLoaded); target.on("extension-ready", onReady); } catch (e) {}
}
app.on("session-created", (ses) => {
  let label = "";
  try { label = ses.storagePath ? path.basename(ses.storagePath) : "in-memory"; } catch (e) {}
  mark("session created", label);
  watchSession(ses, label);
});

let winCount = 0;
let sendWrapped = false;
app.on("browser-window-created", (_e, win) => {
  const n = ++winCount;
  mark("BrowserWindow #" + n + " created");
  win.once("ready-to-show", () => mark("window #" + n + " ready-to-show"));
  win.once("show", () => mark("window #" + n + " shown"));
  const wc = win.webContents;
  wc.once("dom-ready", () => mark("window #" + n + " dom-ready", wc.getURL().slice(0, 120)));
  wc.once("did-finish-load", () => {
    mark("window #" + n + " did-finish-load", wc.getURL().slice(0, 120));
    setTimeout(() => writeLog("info", "[startup] summary " + JSON.stringify(marks)), 20000).unref();
  });
  wc.on("did-fail-load", (_ev, code, desc, url) => mark("window #" + n + " did-fail-load", code + " " + desc + " " + url));
  let consoleLines = 0;
  wc.on("console-message", (...a) => {
    if (!tracing() || ++consoleLines > 300) return;
    // Electron 37: (event) with event.message/level, older: (event, level, message)
    const ev = a[0] || {};
    const msg = typeof a[2] === "string" ? a[2] : ev.message;
    writeLog("info", "[renderer#" + n + "] +" + (Date.now() - PROC_START) + " ms " + String(msg).slice(0, 400));
  });
  if (!sendWrapped) {
    // First main->renderer message per channel (e.g. backend health), during the first 90 s.
    sendWrapped = true;
    try {
      const proto = Object.getPrototypeOf(wc);
      const origSend = proto.send;
      const seen = new Set();
      proto.send = function (channel, ...args) {
        if (tracing() && !seen.has(channel)) { seen.add(channel); writeLog("info", "[ipc->renderer] +" + (Date.now() - PROC_START) + " ms " + channel); }
        return origSend.call(this, channel, ...args);
      };
    } catch (e) {}
  }
});

{
  // First renderer->main invoke per channel during the first 90 s (handle() only; on() listeners stay untouched).
  const { ipcMain } = require("electron");
  const origHandle = ipcMain.handle;
  const seen = new Set();
  ipcMain.handle = function (channel, listener) {
    if (typeof listener !== "function") return origHandle.apply(this, arguments);
    return origHandle.call(this, channel, function (...a) {
      if (tracing() && !seen.has(channel)) { seen.add(channel); writeLog("info", "[ipc<-renderer] +" + (Date.now() - PROC_START) + " ms " + channel); }
      return listener.apply(this, a);
    });
  };
  const origEmit = ipcMain.emit;
  const seenOn = new Set();
  ipcMain.emit = function (channel, ...a) {
    if (channel === "app-ready") mark("renderer app-ready");
    if (tracing() && typeof channel === "string" && !seenOn.has(channel)) { seenOn.add(channel); writeLog("info", "[ipc<-renderer] +" + (Date.now() - PROC_START) + " ms " + channel + " (on)"); }
    return origEmit.call(this, channel, ...a);
  };
}

// Dead Deta endpoints (cross-fetch -> node-fetch -> http(s).request): log every call with its latency.
// SURF_FIXES_BLOCK_DETA=1 (test only) makes them fail immediately, to measure what they cost on startup.
const DETA_RE = /(^|\.)deta\.(space|surf)$/i;
const BLOCK_DETA = !!process.env.SURF_FIXES_BLOCK_DETA;
// Fast activation check: before creating the window Surf awaits GET deta.space/.../deta-os-auth/userdata.
// The server is dead (530) and Surf retries 6x with 0.2/0.4/0.8/1.6 s backoff = ~3.4-3.9 s of blank wait on
// every start (measured), unbounded if the network hangs. Answering locally with 200 + the current user_id
// skips all retries (window at ~1 s instead of ~4.2 s). Never answer 404: Surf then reopens onboarding.
// An empty body makes Surf generate a new user_id, so the existing one is echoed back.
// SURF_FIXES_DETA_STATUS=<code> (test only) answers EVERY Deta call with that status instead.
const FAKE_DETA_STATUS = parseInt(process.env.SURF_FIXES_DETA_STATUS || "", 10) || 0;
const USERDATA_RE = /\/deta-os-auth\/userdata$/;
let fakePort = 0;
if (FAKE_DETA_STATUS || cfg.fastActivationCheck) {
  const srv = require("http").createServer((req, res) => {
    let status = FAKE_DETA_STATUS || 200;
    let body = process.env.SURF_FIXES_DETA_BODY || "";
    if (!body) {
      const u = readUserJson() || {};
      body = JSON.stringify(u.user_id ? { user_id: u.user_id, id: u.user_id } : {});
    }
    res.writeHead(status, { "content-type": "application/json" });
    res.end(body);
  });
  srv.on("error", (e) => log("warn", "local activation responder: " + e.message));
  srv.listen(0, "127.0.0.1", () => { fakePort = srv.address().port; });
  srv.unref();
}
for (const modName of ["http", "https"]) {
  const mod = require(modName);
  for (const fn of ["request", "get"]) {
    const orig = mod[fn];
    mod[fn] = function (...args) {
      let host = "", p = "";
      try {
        const a = args[0];
        if (typeof a === "string" || a instanceof URL) { const u = new URL(a); host = u.hostname; p = u.pathname; }
        else if (a && typeof a === "object") { host = String(a.hostname || a.host || "").replace(/:\d+$/, ""); p = a.path || ""; }
      } catch (e) {}
      if (!DETA_RE.test(host)) return orig.apply(this, args);
      const t0 = Date.now();
      const what = host + p.split("?")[0];
      writeLog("info", "[net] +" + (t0 - PROC_START) + " ms -> " + what + (BLOCK_DETA ? " (blocked)" : ""));
      let req;
      const fake = fakePort && (FAKE_DETA_STATUS || (cfg.fastActivationCheck && USERDATA_RE.test(p.split("?")[0])));
      if (fake && args[0] && typeof args[0] === "object" && !(args[0] instanceof URL)) {
        const o = Object.assign({}, args[0], { protocol: "http:", hostname: "127.0.0.1", host: undefined, port: fakePort, agent: undefined });
        req = require("http").request(o, ...args.slice(1));
      } else {
        req = orig.apply(this, args);
      }
      if (BLOCK_DETA) process.nextTick(() => req.destroy(Object.assign(new Error("blocked by SURF_FIXES_BLOCK_DETA"), { code: "ECONNREFUSED" })));
      req.once("response", (res) => writeLog("info", "[net] " + what + " <- " + res.statusCode + " in " + (Date.now() - t0) + " ms"));
      req.once("error", (e) => writeLog("info", "[net] " + what + " <- error " + (e.code || e.message) + " in " + (Date.now() - t0) + " ms"));
      return req;
    };
  }
}

global.__surfFixes = { log, mark, userData: USER_DATA, config: cfg };

// ---------------------------------------------------------------- single instance / zombie guard

let isPrimary = true;
try {
  isPrimary = app.requestSingleInstanceLock();
} catch (e) { log("warn", "requestSingleInstanceLock failed: " + e.message); }

function findOtherMainInstances(waitMs) {
  // Main (browser) processes of this same Surf.exe, excluding us; with window handle + age.
  const exe = process.execPath.replace(/'/g, "''");
  const script =
    (waitMs ? "Start-Sleep -Milliseconds " + waitMs + ";" : "") +
    "$r=@(Get-CimInstance Win32_Process -Filter \"Name='" + path.basename(process.execPath).replace(/'/g, "''") + "'\" | " +
    "? { $_.ProcessId -ne " + process.pid + " -and $_.ExecutablePath -eq '" + exe + "' -and $_.CommandLine -notmatch '--type=' } | " +
    "% { $p=Get-Process -Id $_.ProcessId -EA SilentlyContinue; if($p){ [pscustomobject]@{pid=$_.ProcessId; hwnd=[int64]$p.MainWindowHandle; age=[int]((Get-Date)-$p.StartTime).TotalSeconds; responding=$p.Responding} } });" +
    "ConvertTo-Json -Compress -InputObject $r";
  try {
    const out = cp.execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      encoding: "utf8", windowsHide: true, timeout: 15000,
    });
    const parsed = JSON.parse(out.trim() || "[]");
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (e) {
    log("warn", "instance probe failed: " + e.message);
    return null;
  }
}

global.__surfFixes.probeInstances = findOtherMainInstances;

if (!isPrimary) {
  log("info", "another Surf instance holds the single-instance lock");
  if (cfg.zombieGuard && process.platform === "win32") {
    // The primary just got 'second-instance' and should now show a window. Give it a moment, then
    // check whether it is a windowless/hung leftover (the classic "click and nothing opens").
    const others = findOtherMainInstances(2500);
    if (others && others.length) {
      log("info", "primary instance(s): " + JSON.stringify(others));
      const zombies = others.filter((o) => (o.hwnd === 0 && o.age > 30) || o.responding === false);
      if (zombies.length === others.length) {
        for (const z of zombies) {
          try {
            cp.execFileSync("taskkill", ["/PID", String(z.pid), "/T", "/F"], { windowsHide: true, timeout: 10000 });
            log("warn", "killed zombie Surf instance pid=" + z.pid);
          } catch (e) { log("warn", "taskkill zombie failed: " + e.message); }
        }
        log("info", "relaunching after zombie cleanup");
        app.relaunch({ args: process.argv.slice(1) });
        app.exit(0);
      }
    }
  }
  if (cfg.secondaryExitEarly) {
    // Electron already handed our argv (URLs) to the primary via 'second-instance'. Letting Surf's own init
    // run here kills the primary's surf-backend (observed: exit code 1 ~2 s after any second launch).
    log("info", "secondary instance: argv forwarded to primary, exiting before Surf init");
    app.exit(0);
  }
} else {
  app.on("second-instance", (_e, argv) => {
    setTimeout(() => {
      try {
        const wins = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
        const visible = wins.filter((w) => w.isVisible());
        log("info", "second-instance: windows=" + wins.length + " visible=" + visible.length + " argv=" + JSON.stringify(argv));
        if (visible.length) {
          const w = visible[0];
          if (w.isMinimized()) w.restore();
          w.focus();
        } else if (Date.now() - T0 > 30000) {
          // A primary with no visible window is useless: start fresh instead of swallowing the launch.
          const urls = (Array.isArray(argv) ? argv.slice(1) : []).filter((a) => typeof a === "string" && !a.startsWith("-"));
          log("warn", "second-instance with no visible window; relaunching" + (urls.length ? " with " + JSON.stringify(urls) : ""));
          app.relaunch({ args: urls });
          app.exit(0);
        }
      } catch (e) { log("warn", "second-instance handler: " + e.message); }
    }, 400);
  });
}

// ---------------------------------------------------------------- embedding model switch (one-time migration)

function readUserJson() {
  try { return JSON.parse(fs.readFileSync(path.join(USER_DATA, "user.json"), "utf8")); } catch (e) { return null; }
}

function migrateEmbeddingModel() {
  const want = cfg.embeddingModel;
  if (!want || !VALID_MODES.has(want) || state.embeddingModel === want) return;

  const userPath = path.join(USER_DATA, "user.json");
  const user = readUserJson();
  const prev = state.embeddingModel || (user && user.settings && user.settings.embedding_model) || null;

  if (prev && prev !== want) {
    // Vectors from different models live in the same 384-d space but are not comparable: start a fresh index.
    const idx = path.join(BACKEND_ROOT, "index.usearch");
    try {
      if (fs.existsSync(idx)) {
        const bak = idx + ".bak-" + prev;
        fs.rmSync(bak, { force: true });
        fs.renameSync(idx, bak);
        log("info", "embedding model " + prev + " -> " + want + ": moved index.usearch to " + path.basename(bak));
      }
    } catch (e) {
      log("warn", "could not move index.usearch, will retry next start: " + e.message);
      return;
    }
  }

  if (user && user.settings && user.settings.embedding_model !== want) {
    try {
      user.settings.embedding_model = want;
      const tmp = userPath + ".surf-fixes.tmp";
      fs.writeFileSync(tmp, JSON.stringify(user));
      fs.renameSync(tmp, userPath);
      log("info", "user.json settings.embedding_model = " + want);
    } catch (e) { log("warn", "could not update user.json: " + e.message); }
  }

  state.embeddingModel = want;
  saveFixes();
}

function pruneUnusedModels(loadedMode) {
  if (!cfg.pruneUnusedModels || !/^english_/.test(loadedMode)) return;
  const cache = path.join(BACKEND_ROOT, "fastembed-cache");
  let entries = [];
  try { entries = fs.readdirSync(cache); } catch (e) { return; }
  if (!entries.some((n) => /bge-.*en/i.test(n))) return; // english model must be on disk
  for (const name of entries) {
    if (!/^models--intfloat--multilingual-e5/i.test(name)) continue;
    fs.rm(path.join(cache, name), { recursive: true, force: true, maxRetries: 2 }, (err) => {
      log(err ? "warn" : "info", (err ? "failed to delete " : "deleted unused model cache ") + name + (err ? ": " + err.message : ""));
    });
  }
}

// ---------------------------------------------------------------- backend spawn hook + watchdog

const BACKEND_RE = /surf-backend(\.exe)?"?$/i;
const backendChildren = new Set();
let lastSpawn = null;
let quitting = false;
let watchdogTimer = null;
let watchdogHistory = [];

const origSpawn = cp.spawn;

function rewriteBackendArgs(args) {
  const want = cfg.embeddingModel;
  if (!want || !VALID_MODES.has(want) || args.length < 3 || args[2] === want) return args;
  const out = args.slice();
  log("info", "backend embedding mode " + args[2] + " -> " + want);
  out[2] = want;
  return out;
}

// ONNX Runtime thread count. fastembed opens the model with one intra-op thread per logical core and spinning
// enabled: every embedding (even one chunk on a tab switch) wakes 24 threads that spin on all cores. ORT reads
// session options from the model's metadata ("ort_config") when ORT_LOAD_CONFIG_FROM_MODEL=1, and those win over
// the caller's. Measured on bge-small-en Q, 512 tokens: 24 threads 123 ms (all cores busy) vs 2 threads 155 ms.
const ORT_KEY = "ort_config";
function protoVarint(n) { const out = []; do { let b = n & 0x7f; n = Math.floor(n / 128); out.push(n ? b | 0x80 : b); } while (n); return Buffer.from(out); }
function ortConfigEntry(threads) {
  const k = Buffer.from(ORT_KEY), v = Buffer.from(JSON.stringify({ session_options: { intra_op_num_threads: threads, inter_op_num_threads: 1 } }));
  const body = Buffer.concat([Buffer.from([0x0a]), protoVarint(k.length), k, Buffer.from([0x12]), protoVarint(v.length), v]);
  return Buffer.concat([Buffer.from([0x72]), protoVarint(body.length), body]); // ModelProto.metadata_props (field 14)
}
function modelFiles() {
  const out = [], root = path.join(BACKEND_ROOT, "fastembed-cache");
  let models = []; try { models = fs.readdirSync(root).filter((n) => n.startsWith("models--")); } catch (e) { return out; }
  for (const m of models) {
    const snaps = path.join(root, m, "snapshots");
    let ids = []; try { ids = fs.readdirSync(snaps); } catch (e) { continue; }
    for (const id of ids) { let fl = []; try { fl = fs.readdirSync(path.join(snaps, id)); } catch (e) {} for (const f of fl) if (f.endsWith(".onnx")) out.push(path.join(snaps, id, f)); }
  }
  return out;
}
function hasOrtConfig(file) {
  try {
    const st = fs.statSync(file), n = Math.min(st.size, 512), buf = Buffer.alloc(n), fd = fs.openSync(file, "r");
    try { fs.readSync(fd, buf, 0, n, st.size - n); } finally { fs.closeSync(fd); }
    return buf.includes(ORT_KEY);
  } catch (e) { return false; }
}
let modelThreadsOk = null;
function modelThreadsReady() {
  if (modelThreadsOk !== null) return modelThreadsOk;
  const threads = Math.floor(Number(cfg.backendThreads) || 0);
  if (threads <= 0) return (modelThreadsOk = false);
  const files = modelFiles();
  let ok = files.length > 0;
  for (const f of files) {
    if (hasOrtConfig(f)) continue;
    try { fs.appendFileSync(f, ortConfigEntry(threads)); log("info", "model " + path.basename(path.dirname(path.dirname(path.dirname(f)))) + ": ONNX threads set to " + threads); }
    catch (e) { ok = false; log("warn", "could not set ONNX threads in " + f + ": " + e.message); }
  }
  // a model downloaded later (first run) gets its config on the next start
  return (modelThreadsOk = ok);
}

// The backend embeds every page/transcript with ONNX Runtime on all logical cores (24 threads busy for ~1 s
// at each page = 20-30% CPU). Confine it to the last few cores at below-normal priority: indexing is
// background work, a little slower is fine.
function throttleBackend(child) {
  const pid = child && child.pid;
  if (!pid) return;
  if (cfg.backendLowPriority) {
    try { os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { log("warn", "backend priority: " + e.message); }
  }
  const total = os.cpus().length, want = Number(cfg.backendCores) || 0;
  if (process.platform !== "win32" || want <= 0 || want >= total || total > 64) return;
  const mask = ((1n << BigInt(want)) - 1n) << BigInt(total - want);
  const ps = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  cp.execFile(ps, ["-NoProfile", "-NonInteractive", "-Command", "(Get-Process -Id " + pid + ").ProcessorAffinity = [IntPtr][long]" + mask.toString()],
    { windowsHide: true, timeout: 15000 }, (err) => {
      log(err ? "warn" : "info", "backend pid=" + pid + (err ? " affinity failed: " + err.message : " limited to " + want + "/" + total + " cores, priority " + (cfg.backendLowPriority ? "below normal" : "normal")));
    });
}

function watchBackend(child, spec, ours) {
  backendChildren.add(child);
  try { throttleBackend(child); } catch (e) { log("warn", "throttleBackend: " + e.message); }
  if (ours) child.__surfFixesOwned = true;
  const mode = spec.args[2] || "";
  const started = Date.now();
  log("info", (ours ? "watchdog spawned" : "backend spawned") + " pid=" + child.pid + " args=" + JSON.stringify(spec.args));
  mark(ours ? "backend respawned by watchdog" : "backend spawned", "pid=" + child.pid + " mode=" + mode);

  let tail = "";
  let ready = false;
  const onData = (chunk) => {
    const text = tail + chunk.toString();
    const lines = text.split(/\r?\n/);
    tail = lines.pop().slice(-2000);
    for (const line of lines) {
      if (ours && line.trim()) writeLog("info", "[backend:own] " + line.replace(/\x1b\[[0-9;]*m/g, ""));
      if (line.includes(" healthy")) mark("backend healthy", "pid=" + child.pid);
      if (line.includes("listening for incoming connections")) mark("backend socket listening", "pid=" + child.pid);
      if (!ready && line.includes("Successfully initialized fastembed model")) {
        ready = true;
        mark("backend model loaded", mode + " pid=" + child.pid);
        log("info", "backend model ready (" + mode + ") in " + (Date.now() - started) + " ms");
        setTimeout(() => pruneUnusedModels(mode), 30000);
      }
    }
  };
  if (child.stdout) child.stdout.on("data", onData);
  if (child.stderr) child.stderr.on("data", onData);

  child.on("error", (e) => log("warn", "backend pid=" + child.pid + " error: " + e.message));
  child.on("exit", (code, signal) => {
    backendChildren.delete(child);
    const alive = Date.now() - started;
    log(quitting ? "info" : "warn", "backend pid=" + child.pid + " exited code=" + code + " signal=" + signal + " after " + alive + " ms");
    if (!quitting) scheduleWatchdog();
  });
}

function scheduleWatchdog() {
  if (!cfg.backendWatchdog) return;
  clearTimeout(watchdogTimer);
  // Surf's own manager restarts the backend a few times and then gives up for good. Only step in when
  // nothing respawned it for a while (a fresh spawn by the manager lands in backendChildren and wins).
  watchdogTimer = setTimeout(() => {
    if (quitting || backendChildren.size > 0 || !lastSpawn) return;
    const now = Date.now();
    watchdogHistory = watchdogHistory.filter((t) => now - t < 10 * 60 * 1000);
    if (watchdogHistory.length >= 5) {
      log("error", "watchdog: backend keeps dying (5 restarts in 10 min); giving up");
      return;
    }
    watchdogHistory.push(now);
    try {
      const opts = Object.assign({}, lastSpawn.options, { windowsHide: true });
      if (!opts.stdio || opts.stdio === "inherit") opts.stdio = ["ignore", "pipe", "pipe"];
      const child = origSpawn.call(cp, lastSpawn.command, lastSpawn.args, opts);
      watchBackend(child, lastSpawn, true);
    } catch (e) { log("error", "watchdog spawn failed: " + e.message); }
  }, 10000);
  if (watchdogTimer.unref) watchdogTimer.unref();
}

cp.spawn = function (command, args, options) {
  if (typeof command === "string" && BACKEND_RE.test(command) && Array.isArray(args)) {
    try {
      const newArgs = rewriteBackendArgs(args);
      const extraEnv = {};
      if (cfg.backendRustLog && typeof cfg.backendRustLog === "string") extraEnv.RUST_LOG = cfg.backendRustLog;
      if (modelThreadsReady()) extraEnv.ORT_LOAD_CONFIG_FROM_MODEL = "1";
      const bt = Math.floor(Number(cfg.backendBatchThreads) || Math.max(1, Math.min(2, Math.floor(os.cpus().length / 4))));
      extraEnv.RAYON_NUM_THREADS = String(bt);
      if (Object.keys(extraEnv).length) {
        options = Object.assign({}, options, { env: Object.assign({}, (options && options.env) || process.env, extraEnv) });
      }
      const child = origSpawn.call(this, command, newArgs, options);
      lastSpawn = { command, args: newArgs, options: options || {} };
      try { watchBackend(child, lastSpawn, false); } catch (e) { log("warn", "watchBackend: " + e.message); }
      return child;
    } catch (e) {
      log("error", "backend spawn hook failed, falling back: " + e.message);
    }
  }
  return origSpawn.apply(this, arguments);
};

// Surf restarts its backend with `taskkill /F /IM surf-backend.exe /T`, which kills EVERY Surf backend on the PC
// (another Windows user's, a second profile's). Scope it to backends started for this profile's data folder;
// same contract as taskkill (exit 0 if something was killed, non-zero otherwise) so Surf's own logic is unchanged.
const TASKKILL_ALL_RE = /^\s*taskkill\s+\/F\s+\/IM\s+surf-backend\.exe(\s+\/T)?\s*$/i;
function scopedBackendKill(cmd) {
  if (process.platform !== "win32" || typeof cmd !== "string" || !TASKKILL_ALL_RE.test(cmd)) return null;
  const root = BACKEND_ROOT.toLowerCase().replace(/'/g, "''");
  const ps = "$ProgressPreference='SilentlyContinue';$r=@(Get-CimInstance Win32_Process -Filter \"Name='surf-backend.exe'\" | Where-Object { $_.CommandLine -and $_.CommandLine.ToLower().Contains('" + root + "') });" +
    "foreach($p in $r){ Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }; if($r.Count){ exit 0 } else { exit 1 }";
  return "powershell.exe -NoProfile -NonInteractive -EncodedCommand " + Buffer.from(ps, "utf16le").toString("base64");
}
// Visibility: record child_process calls that touch the backend (all of them in a secondary instance).
for (const name of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync"]) {
  const orig = cp[name];
  if (typeof orig !== "function") continue;
  cp[name] = function (...a) {
    try {
      const s = typeof a[0] === "string" ? a[0] + (Array.isArray(a[1]) ? " " + a[1].join(" ") : "") : "";
      if (!isPrimary || /surf-backend/i.test(s)) writeLog("info", "[surf-fixes] child_process." + name + ": " + s);
      if (name === "exec" || name === "execSync") {
        const scoped = scopedBackendKill(a[0]);
        if (scoped) { // surf-fix-43
          writeLog("info", "[surf-fixes] backend kill scoped to this profile");
          a[0] = scoped;
          if (a[1] && typeof a[1] === "object" && !Array.isArray(a[1])) a[1] = Object.assign({}, a[1], { windowsHide: true });
          else if (typeof a[1] === "function") a.splice(1, 0, { windowsHide: true });
          else if (a[1] === undefined) a[1] = { windowsHide: true };
        }
      }
    } catch (e) {}
    return orig.apply(this, a);
  };
}
{
  const origKill = process.kill;
  process.kill = function (pid, sig) {
    if (!isPrimary) writeLog("info", "[surf-fixes] process.kill(" + pid + ", " + sig + ")");
    return origKill.apply(process, arguments);
  };
}

app.on("will-quit", () => {
  quitting = true;
  clearTimeout(watchdogTimer);
  // Never let a hung shutdown keep the single-instance lock (next launch would silently do nothing).
  const t = setTimeout(() => { log("warn", "shutdown hung for 10 s, forcing exit"); app.exit(0); }, 10000);
  if (t.unref) t.unref();
});

app.on("quit", () => {
  quitting = true;
  for (const c of backendChildren) {
    if (c.exitCode === null && !c.killed) {
      try { c.kill(); log("info", "killed backend pid=" + c.pid + " on quit"); } catch (e) {}
    }
  }
});

// ---------------------------------------------------------------- startup cleanup (primary only, before any session opens)

function dirSize(dir, budget) {
  // Bounded recursive size; returns -1 if the entry budget runs out.
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { continue; }
    for (const ent of ents) {
      if (--budget.left < 0) return -1;
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) stack.push(p);
      else { try { total += fs.statSync(p).size; } catch (e) {} }
    }
  }
  return total;
}

function rm(p, why) {
  try {
    fs.rmSync(p, { recursive: true, force: true, maxRetries: 2 });
    log("info", "cleanup: removed " + p + " (" + why + ")");
    return true;
  } catch (e) { log("warn", "cleanup: could not remove " + p + ": " + e.message); return false; }
}

function cleanTempNodes() {
  if (process.env.SURF_USERDATA_DIR) return; // test profile: never touch the real %TEMP%
  // Electron copies every .node loaded from inside app.asar to %TEMP%\<uuid>.tmp.node and never deletes it.
  const sizes = new Set();
  const appRoot = path.join(__dirname, "..", "..", "..");
  for (const rel of [
    "node_modules/@horizon/backend/index.node",
    "node_modules/@img/sharp-win32-x64/lib/sharp-win32-x64.node",
    "node_modules/electron-drag-click/build/Release/electron_drag_click.node",
  ]) { try { sizes.add(fs.statSync(path.join(appRoot, rel)).size); } catch (e) {} }
  try {
    for (const f of fs.readdirSync(path.join(appRoot, "out", "main", "chunks"))) {
      if (f.endsWith(".node")) sizes.add(fs.statSync(path.join(appRoot, "out", "main", "chunks", f)).size);
    }
  } catch (e) {}
  if (!sizes.size) return;

  const tmp = os.tmpdir();
  const re = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp\.node$/i;
  let n = 0, bytes = 0;
  let names = [];
  try { names = fs.readdirSync(tmp); } catch (e) { return; }
  for (const f of names) {
    if (!re.test(f)) continue;
    const p = path.join(tmp, f);
    try {
      const st = fs.statSync(p);
      if (!sizes.has(st.size) || Date.now() - st.mtimeMs < 10 * 60 * 1000) continue;
      fs.unlinkSync(p); // fails harmlessly while some process still has it loaded
      n++; bytes += st.size;
    } catch (e) {}
  }
  if (n) log("info", "cleanup: deleted " + n + " stale .tmp.node files (" + Math.round(bytes / 1048576) + " MB)");
}

function cleanCaches() {
  const DAY = 24 * 3600 * 1000;
  if (state.lastCacheSweep && Date.now() - state.lastCacheSweep < DAY) return;
  const started = Date.now();
  const MB = 1048576;
  const profiles = [USER_DATA];
  try {
    for (const p of fs.readdirSync(path.join(USER_DATA, "Partitions"))) profiles.push(path.join(USER_DATA, "Partitions", p));
  } catch (e) {}

  const caps = [["Code Cache", 250], ["GPUCache", 64], ["DawnGraphiteCache", 64], ["DawnWebGPUCache", 64], ["GrShaderCache", 64]];
  for (const prof of profiles) {
    for (const [name, capMb] of caps) {
      if (Date.now() - started > 4000) break;
      const d = path.join(prof, name);
      if (!fs.existsSync(d)) continue;
      const size = dirSize(d, { left: 60000 });
      if (size < 0 || size > capMb * MB) rm(d, (size < 0 ? "too many files" : Math.round(size / MB) + " MB") + " > cap " + capMb + " MB");
    }
    // Website Cache Storage (offline caches of x.com, youtube…). Only big per-site folders; extension
    // service workers (registrations + scripts) live elsewhere and are not touched.
    const cs = path.join(prof, "Service Worker", "CacheStorage");
    let origins = [];
    try { origins = fs.readdirSync(cs); } catch (e) {}
    for (const o of origins) {
      if (Date.now() - started > 4000) break;
      const d = path.join(cs, o);
      let idx = "";
      try { idx = fs.readFileSync(path.join(d, "index.txt"), "latin1"); } catch (e) {}
      if (/chrome-extension:|proton\.me/i.test(idx)) continue;
      const size = dirSize(d, { left: 30000 });
      if (size > 100 * MB) {
        const m = idx.match(/https?:\/\/[a-z0-9.-]+/i);
        rm(d, "CacheStorage " + (m ? m[0] : o) + " " + Math.round(size / MB) + " MB");
      }
    }
  }
  state.lastCacheSweep = Date.now();
  saveFixes();
  log("info", "cache sweep took " + (Date.now() - started) + " ms");
}

if (isPrimary) {
  try { migrateEmbeddingModel(); } catch (e) { log("warn", "migrateEmbeddingModel: " + e.message); }
  if (cfg.startupCleanup) {
    try { cleanTempNodes(); } catch (e) { log("warn", "cleanTempNodes: " + e.message); }
    try { cleanCaches(); } catch (e) { log("warn", "cleanCaches: " + e.message); }
  }
}

log("info", "surf-fixes/10 ready in " + (Date.now() - T0) + " ms (primary=" + isPrimary + ", embedding=" + cfg.embeddingModel + ")");
