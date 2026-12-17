"use strict";
// Surf fix 32: YouTube transcripts for the AI (chat with a video, saved videos).
// Surf's native module asked youtubei/v1/player as a 2024 WEB client -> "UNPLAYABLE", no captions, and it parses
// the legacy <transcript><text start dur> XML. Patch 32 rewrites that URL in the native module (same length) to
// this local shim, which:
//   1) asks YouTube as the IOS/ANDROID client (works for most videos) and serves captions as legacy srv1 XML;
//   2) if YouTube demands "confirm you're not a bot", uses an open Surf tab showing that video (the user's logged-in
//      session): briefly loads the player's captions to capture the PO-token timedtext URL, fetches it as srv1.
const http = require("http");
const { webContents } = require("electron");

const PORT = 47656;
const log = (lvl, m) => { try { (global.__surfFixes && global.__surfFixes.log || console.log)(lvl, "[surf-fixes/32] " + m); } catch (e) {} };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";
const CLIENTS = [
  { clientName: "IOS", clientVersion: "20.10.4", deviceMake: "Apple", deviceModel: "iPhone16,2", osName: "iPhone", osVersion: "18.3.2" },
  { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30 },
];
const xmlCache = new Map(); // videoId -> { xml, t }

function pickTrack(tracks) {
  const manual = tracks.filter((t) => t.kind !== "asr");
  return manual.find((t) => /^es/.test(t.languageCode)) || manual[0] || tracks.find((t) => t.kind === "asr") || tracks[0];
}
const srv1 = (u) => u.replace(/&fmt=[^&]*/g, "") + "&fmt=srv1";

async function viaMobileClients(videoId) {
  for (const c of CLIENTS) {
    try {
      const r = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
        method: "POST", headers: { "content-type": "application/json", "user-agent": UA },
        body: JSON.stringify({ context: { client: { ...c, hl: "es", gl: "ES" } }, videoId }) });
      const j = await r.json();
      const tracks = j?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      if (!tracks.length) { log("info", c.clientName + " " + videoId + ": " + (j?.playabilityStatus?.status || "?") + " no tracks"); continue; }
      const t = pickTrack(tracks);
      const x = await (await fetch(srv1(t.baseUrl), { headers: { "user-agent": UA } })).text();
      if (/<text /.test(x)) return x;
    } catch (e) { log("warn", c.clientName + " failed: " + e.message); }
  }
  return null;
}

// Runs inside the YouTube page: capture the player's own timedtext request (carries the PO token), fetch it as srv1.
const PAGE_JS = `(async (videoId) => {
  const p = document.getElementById("movie_player");
  if (!p || !p.getVideoData || p.getVideoData().video_id !== videoId) return { err: "player not on video" };
  const resp = window.ytInitialPlayerResponse && window.ytInitialPlayerResponse.videoDetails?.videoId === videoId ? window.ytInitialPlayerResponse : (p.getPlayerResponse ? p.getPlayerResponse() : null);
  const tracks = resp?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  if (!tracks.length) return { err: "no caption tracks" };
  const manual = tracks.filter(t => t.kind !== "asr");
  const t = manual.find(x => /^es/.test(x.languageCode)) || manual[0] || tracks[0];
  let url = (performance.getEntriesByType("resource").map(e => e.name).reverse().find(n => n.includes("/api/timedtext") && n.includes("v=" + videoId) && n.includes("pot=")) || null);
  let restore = null;
  if (!url) {
    const seen = new Promise((res) => {
      const ob = new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name.includes("/api/timedtext") && e.name.includes("pot=")) { ob.disconnect(); res(e.name); } });
      ob.observe({ type: "resource", buffered: false }); setTimeout(() => { ob.disconnect(); res(null); }, 8000);
    });
    let prev = null; try { prev = p.getOption("captions", "track"); } catch (e) {}
    try { p.loadModule("captions"); p.setOption("captions", "track", { languageCode: t.languageCode, kind: t.kind || "" }); } catch (e) {}
    restore = () => { try { if (prev && prev.languageCode) p.setOption("captions", "track", prev); else { p.setOption("captions", "track", {}); p.unloadModule("captions"); } } catch (e) {} };
    url = await seen;
  }
  if (!url) { restore && restore(); return { err: "no timedtext request captured" }; }
  const r = await fetch(url.replace(/&fmt=[^&]*/g, "") + "&fmt=srv1", { credentials: "include" });
  const xml = await r.text();
  restore && restore();
  return { xml, lang: t.languageCode };
})`;

async function viaOpenTab(videoId) {
  const wcs = webContents.getAllWebContents().filter((w) => {
    try { return !w.isDestroyed() && /youtube\.com\/watch/.test(w.getURL()) && new URL(w.getURL()).searchParams.get("v") === videoId; } catch (e) { return false; }
  });
  for (const wc of wcs) {
    try {
      const r = await wc.executeJavaScript(PAGE_JS + "(" + JSON.stringify(videoId) + ")", true);
      if (r && r.xml && /<text /.test(r.xml)) { log("info", "tab transcript ok " + videoId + " (" + r.lang + ")"); return r.xml; }
      log("info", "tab transcript " + videoId + ": " + (r && r.err || "empty"));
    } catch (e) { log("warn", "tab transcript failed: " + e.message); }
  }
  return null;
}

async function transcriptXml(videoId) {
  const c = xmlCache.get(videoId);
  if (c && Date.now() - c.t < 6 * 3600e3) return c.xml;
  const xml = (await viaMobileClients(videoId)) || (await viaOpenTab(videoId));
  if (xml) xmlCache.set(videoId, { xml, t: Date.now() });
  return xml;
}

const server = http.createServer(async (req, res) => {
  try {
    // the native module calls "//youtubei/v1/player" (double slash keeps the patched literal at 42 bytes);
    // new URL() would read "//youtubei" as a host, so split the path by hand
    const [path, qs = ""] = String(req.url || "").split("?");
    const u = { pathname: path.replace(/^\/+/, "/"), searchParams: new URLSearchParams(qs) };
    if (req.method === "POST" && /\/youtubei\/v1\/player$/.test(u.pathname)) {
      let body = ""; for await (const ch of req) body += ch;
      const videoId = (JSON.parse(body || "{}").videoId || "").toString();
      const xml = /^[\w-]{6,}$/.test(videoId) ? await transcriptXml(videoId) : null;
      const out = xml
        ? { playabilityStatus: { status: "OK" }, captions: { playerCaptionsTracklistRenderer: { captionTracks: [
            { baseUrl: "http://127.0.0.1:" + PORT + "/xml?v=" + encodeURIComponent(videoId), languageCode: "en", kind: "", name: { simpleText: "auto" } }] } } }
        : { playabilityStatus: { status: "ERROR", reason: "no transcript available" } };
      log("info", "player " + videoId + " -> " + (xml ? "transcript " + xml.length + " bytes" : "none"));
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(out)); return;
    }
    if (req.method === "GET" && u.pathname === "/xml") {
      const c = xmlCache.get(u.searchParams.get("v") || "");
      res.writeHead(c ? 200 : 404, { "content-type": "text/xml; charset=utf-8" }); res.end(c ? c.xml : ""); return;
    }
    res.writeHead(404); res.end();
  } catch (e) { log("warn", "shim error: " + e.message); try { res.writeHead(500); res.end(); } catch (e2) {} }
});
server.on("error", (e) => log("warn", "listen failed: " + e.message));
server.listen(PORT, "127.0.0.1", () => log("info", "listening on 127.0.0.1:" + PORT));
