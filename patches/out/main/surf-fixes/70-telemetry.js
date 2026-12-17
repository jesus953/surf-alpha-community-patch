"use strict";
// Surf fix 70: silence telemetry and calls to Deta's dead servers (shut down Nov 2024).
// Loaded by intercept.js before index.jsc. Everything here is best-effort: any failure leaves Surf untouched.
//  - Node-side requests to dead hosts fail instantly (no DNS, no socket) and the startup retry backoff is skipped
//  - announcements -> empty list, electron-updater checks -> no-op
//  - webRequest safety net for every session, composed with any other onBeforeRequest user (e.g. the adblocker)
//  - adblocker filter lists cached on disk instead of downloading 13 lists from GitHub on every launch
//  - known dead-server noise filtered out of the main-process console
const fs = require("fs");
const path = require("path");
const Module = require("module");

const DEAD_HOSTS = ["deta.space", "telemetry.deta.surf", "assets.deta.surf", "ea.browser.deta.surf"];
// Deta's own Sentry project (PDF viewer error reports); org-specific host, so websites using Sentry are unaffected
const SENTRY_HOST = "o371570.ingest.us.sentry.io";
const DEAD_PATTERNS = ["*://deta.space/api/*", "*://telemetry.deta.surf/*", "*://assets.deta.surf/*", "*://ea.browser.deta.surf/*", "*://" + SENTRY_HOST + "/*"];
const APP_ONLY_PATTERNS = ["*://*.amplitude.com/*"]; // only for Surf's own UI sessions, never for websites
const ANNOUNCEMENTS_URL = "https://assets.deta.surf/updates/v0/announcements";

function hostOf(u) {
  try { return new URL(String(u)).hostname.toLowerCase(); } catch (e) { return ""; }
}
function isDeadHost(h) {
  h = String(h || "").toLowerCase().replace(/:\d+$/, "");
  return DEAD_HOSTS.includes(h);
}
function isDeadUrl(u) {
  const h = hostOf(u);
  if (!isDeadHost(h)) return false;
  return h !== "deta.space" || /^https?:\/\/deta\.space\/api\//i.test(String(u));
}

// ---------- 1. Node http/https: dead hosts fail instantly ----------
let lastDeadFail = 0;
function fakeFailingRequest(host) {
  const { EventEmitter } = require("events");
  const req = new EventEmitter();
  const noop = () => req;
  Object.assign(req, { write: () => true, end: noop, abort: noop, destroy: noop, setTimeout: noop, setHeader: noop, getHeader: () => undefined, removeHeader: noop, setNoDelay: noop, setSocketKeepAlive: noop, flushHeaders: noop });
  req.aborted = false; req.destroyed = false;
  process.nextTick(() => {
    lastDeadFail = Date.now();
    const err = new Error("connect ECONNREFUSED " + host + " (blocked: Deta servers are offline)");
    err.code = "ECONNREFUSED";
    req.emit("error", err);
  });
  return req;
}
function wrapHttp(mod) {
  for (const fn of ["request", "get"]) {
    const orig = mod[fn];
    if (typeof orig !== "function" || orig.__surf70) continue;
    const wrapped = function (a, b, c) {
      try {
        let host = "", p = "";
        if (typeof a === "string" || a instanceof URL) { host = hostOf(a); try { p = new URL(String(a)).pathname; } catch (e) {} }
        else if (a && typeof a === "object") { host = a.hostname || a.host || ""; p = String(a.path || ""); }
        // patch 10 answers the activation check locally (200 + current user_id, one attempt): let it through to 10's hook
        const fast = global.__surfFixes && global.__surfFixes.config && global.__surfFixes.config.fastActivationCheck;
        if (fast && /\/deta-os-auth\/userdata$/.test(p.split("?")[0])) return orig.apply(this, arguments);
        if (isDeadHost(host)) return fakeFailingRequest(host);
      } catch (e) {}
      return orig.apply(this, arguments);
    };
    wrapped.__surf70 = true;
    mod[fn] = wrapped;
  }
}
try { wrapHttp(require("https")); wrapHttp(require("http")); } catch (e) {}

// AuthenticatedAPI.requestJSONWithRetry waits 100,200,400,800,1600 ms between attempts (~3.1 s on the
// startup path, before the main window and the backend start). When the failure came from a blocked dead
// host, skip that wait. Only timers scheduled from requestJSONWithRetry right after such a failure are touched.
try {
  const BACKOFFS = new Set([100, 200, 400, 800, 1600]);
  const origSetTimeout = global.setTimeout;
  const patched = function (fn, ms, ...rest) {
    if (BACKOFFS.has(ms) && Date.now() - lastDeadFail < 100) {
      const st = new Error().stack || "";
      if (st.includes("requestJSONWithRetry")) ms = 0;
    }
    return origSetTimeout.call(this, fn, ms, ...rest);
  };
  Object.defineProperty(patched, "name", { value: "setTimeout" });
  if (origSetTimeout[require("util").promisify.custom]) patched[require("util").promisify.custom] = origSetTimeout[require("util").promisify.custom];
  global.setTimeout = patched;
} catch (e) {}

// ---------- 2. global fetch (undici): announcements -> [], other dead hosts -> instant failure ----------
try {
  const origFetch = global.fetch;
  if (typeof origFetch === "function" && !origFetch.__surf70) {
    const f = function (input, init) {
      try {
        const u = typeof input === "string" ? input : (input && (input.url || input.href)) || "";
        if (isDeadUrl(u) || isDeadHost(hostOf(u))) {
          if (String(u).startsWith(ANNOUNCEMENTS_URL)) {
            return Promise.resolve(new Response("[]", { status: 200, headers: { "content-type": "application/json" } }));
          }
          lastDeadFail = Date.now();
          return Promise.reject(new TypeError("fetch failed (blocked: Deta servers are offline)"));
        }
      } catch (e) {}
      return origFetch.apply(this, arguments);
    };
    f.__surf70 = true;
    global.fetch = f;
  }
} catch (e) {}

// ---------- 3. module hooks: electron-updater no-op, adblocker list caching ----------
const origLoad = Module._load;
const patchedModules = new WeakSet();
function patchUpdater(m) {
  // Surf builds its own NsisUpdater against assets.deta.surf (dead). Patch the shared base class, never the
  // lazy `autoUpdater` getter (that would instantiate an updater). null is what electron-updater itself
  // returns when updates are not applicable, so callers already handle it.
  const AU = m && m.AppUpdater;
  const proto = AU && AU.prototype;
  if (!proto || patchedModules.has(proto)) return;
  patchedModules.add(proto);
  proto.checkForUpdates = function () { return Promise.resolve(null); };
  proto.checkForUpdatesAndNotify = function () { return Promise.resolve(null); };
  proto.downloadUpdate = function () { return Promise.resolve([]); };
}
function adblockCaching() {
  const { app } = require("electron");
  const file = path.join(app.getPath("userData"), "adblocker-engine.bin");
  try {
    const st = fs.statSync(file);
    if (Date.now() - st.mtimeMs > 7 * 24 * 3600 * 1000) fs.unlinkSync(file); // refresh lists weekly
  } catch (e) {}
  return { path: file, read: (p) => fs.promises.readFile(p), write: (p, buf) => fs.promises.writeFile(p, buf) };
}
function patchAdblocker(m) {
  const EB = m && m.ElectronBlocker;
  if (!EB || patchedModules.has(EB)) return;
  patchedModules.add(EB);
  for (const name of ["fromPrebuiltAdsOnly", "fromPrebuiltAdsAndTracking", "fromPrebuiltFull"]) {
    const orig = EB[name];
    if (typeof orig !== "function") continue;
    EB[name] = function (fetchImpl, caching) {
      try { if (caching === undefined) caching = adblockCaching(); } catch (e) {}
      return orig.call(this, fetchImpl, caching);
    };
  }
}
Module._load = function (request, parent, isMain) {
  const m = origLoad.apply(this, arguments);
  try {
    if (request === "electron-updater") patchUpdater(m);
    else if (request === "@ghostery/adblocker-electron") patchAdblocker(m);
  } catch (e) {}
  return m;
};

// ---------- 4. webRequest safety net, composed with other onBeforeRequest listeners ----------
function patternToRegExp(p) {
  if (p === "<all_urls>") return /^(https?|wss?|ftp|file|data|blob|chrome-extension|surf|surflet):/i;
  const m = /^(\*|https?|wss?|ftp|file):\/\/(\*|\*\.[^/*]+|[^/*]+)?(\/.*)?$/i.exec(p);
  if (!m) return null;
  const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  const scheme = m[1] === "*" ? "(https?|wss?)" : esc(m[1]);
  let host = m[2] || "";
  host = host === "*" ? "[^/]*" : host.startsWith("*.") ? "([^/]*\\.)?" + esc(host.slice(2)) : esc(host);
  const pth = esc(m[3] || "/").replace(/\*/g, ".*");
  return new RegExp("^" + scheme + "://" + host + "(:\\d+)?" + pth + "$", "i");
}
function compileFilter(filter) {
  const urls = (filter && filter.urls && filter.urls.length ? filter.urls : ["<all_urls>"]).map(patternToRegExp);
  const types = filter && filter.types && filter.types.length ? new Set(filter.types) : null;
  return (d) => (!types || types.has(d.resourceType)) && urls.some((r) => !r || r.test(d.url));
}
function installNet(ses, appOnly) {
  const wr = ses && ses.webRequest;
  if (!wr || wr.__surf70) return;
  const native = wr.onBeforeRequest.bind(wr);
  const blocked = appOnly ? DEAD_PATTERNS.concat(APP_ONLY_PATTERNS) : DEAD_PATTERNS;
  const isBlocked = compileFilter({ urls: blocked });
  let theirs = null; // { match, listener }
  // surf-fix-51: Electron 37's webRequest redirect path (ProxyingURLLoaderFactory::ContinueToBeforeRedirect) calls
  // target_client_->OnReceiveRedirect without checking the client is still connected: when the page has already
  // dropped the request (YouTube does it when the ad ends) the whole browser process dies (0xC0000005). The adblocker
  // answers its $redirect rules (stub scripts) with redirectURL; block those requests instead (cancel is safe:
  // OnRequestError checks target_client_). Off with "adblock_redirects": true in surf-fixes.json.
  let keepRedirects = false;
  try { keepRedirects = JSON.parse(fs.readFileSync(path.join(require("electron").app.getPath("userData"), "surf-fixes.json"), "utf8")).adblock_redirects === true; } catch (e) {}
  let redirLogged = 0;
  const safeCb = (d, cb) => (r) => {
    if (!keepRedirects && r && r.redirectURL) {
      if (redirLogged < 20) { redirLogged++; try { console.log("[surf-fixes/70] surf-fix-51 redirect -> cancel: " + String(d.url).slice(0, 140) + " -> " + String(r.redirectURL).slice(0, 60)); } catch (e) {} }
      return cb({ cancel: true });
    }
    cb(r);
  };
  const apply = () => {
    if (!theirs) {
      native({ urls: blocked }, (d, cb) => cb({ cancel: true }));
    } else {
      native({ urls: ["<all_urls>"] }, (d, cb) => {
        if (isBlocked(d)) return cb({ cancel: true });
        if (theirs.match(d)) return theirs.listener(d, safeCb(d, cb));
        cb({});
      });
    }
  };
  wr.onBeforeRequest = function (a, b) {
    try {
      if (a === null || (a === undefined && b === undefined)) theirs = null;
      else if (typeof a === "function") theirs = { match: () => true, listener: a };
      else if (b === null || b === undefined) theirs = null;
      else theirs = { match: compileFilter(a), listener: b };
      apply();
    } catch (e) {
      return native(a, b);
    }
  };
  wr.__surf70 = true;
  apply();
}
try {
  const { app, session } = require("electron");
  const label = (ses) => path.basename(ses.storagePath || "");
  app.on("session-created", (ses) => { try { installNet(ses, label(ses) !== "horizon"); } catch (e) {} });
  app.whenReady().then(() => { try { installNet(session.defaultSession, true); } catch (e) {} });
} catch (e) {}

// ---------- 5. default-browser check: Surf runs 2 blocking `reg query` (execSync) every minute ----------
// Cache the answer for 10 minutes so the main process isn't blocked spawning reg.exe all the time.
try {
  const cp = require("child_process");
  const origExecSync = cp.execSync;
  const cache = new Map();
  const RE = /^reg(\.exe)? query .*UrlAssociations\\https?\\UserChoice/i;
  if (typeof origExecSync === "function" && !origExecSync.__surf70) {
    const w = function (cmd, opts) {
      if (typeof cmd === "string" && RE.test(cmd)) {
        const key = cmd + "|" + JSON.stringify(opts || null);
        const hit = cache.get(key);
        if (hit && Date.now() - hit.t < 10 * 60 * 1000) {
          if (hit.err) throw hit.err;
          return hit.out;
        }
        try {
          const out = origExecSync.apply(this, arguments);
          cache.set(key, { t: Date.now(), out });
          return out;
        } catch (err) {
          cache.set(key, { t: Date.now(), err });
          throw err;
        }
      }
      return origExecSync.apply(this, arguments);
    };
    w.__surf70 = true;
    cp.execSync = w;
  }
} catch (e) {}

// ---------- 6. main console: drop dead-server noise ----------
try {
  const NOISE = [
    /deta\.(space|surf)/i,
    /Error checking if app is activated/i,
    /Request failed( after maximum retries)?: <none>/i,
    /Error fetching announcements/i,
    /Error patching user telemetry id/i,
    /electron-drag-click: Unsupported platform/i,
    /'session\.getAllExtensions' is deprecated/i,
  ];
  let suppressed = 0;
  const text = (args) => args.map((x) => (x instanceof Error ? (x.message || "") + " " + (x.stack || "") : typeof x === "string" ? x : "")).join(" ");
  for (const k of ["log", "info", "warn", "error", "debug"]) {
    const orig = console[k];
    if (typeof orig !== "function") continue;
    console[k] = function (...args) {
      try { if (NOISE.some((r) => r.test(text(args)))) { suppressed++; return; } } catch (e) {}
      return orig.apply(this, args);
    };
  }
  setTimeout(() => { if (suppressed) console.log("[surf-fixes/70] suppressed " + suppressed + " dead-server log lines"); }, 60000).unref();
} catch (e) {}
