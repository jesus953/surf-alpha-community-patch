"use strict";
// Surf fix 80: "Navegar por mí" — Arc Search "Browse for me"-style answer pages.
//
// Typing "? <consulta>" in the address bar / command bar (or picking "Navegar por mí ✨") opens
//   http://127.0.0.1:47655/buscar?q=<consulta>
// served by this module. The page streams progress + the answer over SSE from /api/stream:
//   1. search DuckDuckGo (HTML endpoint, no API key, no paid provider web-search tool)
//   2. fetch the top ~5 result pages in parallel (short timeouts) and extract readable text (token budget)
//   3. ONE streamed chat completion with the model currently SELECTED in Surf's settings (user.json),
//      through patch 30's local proxy (anthropic/openai) or the custom model's own endpoint.
// Answers are cached per (model, query) for 24 h (memory + <userData>/surf-fixes-browse-cache.json), and a
// reload while generating attaches to the running job, so nothing is paid twice.
//
// Safety: binds to 127.0.0.1, checks the Host header (DNS rebinding), API only same-origin (Sec-Fetch-Site),
// pages opened by another website (Sec-Fetch-Site: cross-site) never auto-start — they ask for a click.
// The API key is read from user.json at call time, sent only to the provider/proxy, never logged.

const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");

let electron = null;
try { electron = require("electron"); if (typeof electron === "string") electron = null; } catch (e) { electron = null; }
const app = electron && electron.app;

const PORT = Number(process.env.SURF_BROWSE_PORT) || 47655;
const HOST = "127.0.0.1";
const AI_PROXY_PORT = Number(process.env.SURF_AI_PROXY_PORT) || 47654;
const DDG_HTML = process.env.SURF_BROWSE_DDG_URL || "https://html.duckduckgo.com/html/";
const DDG_LITE = process.env.SURF_BROWSE_DDG_LITE_URL || "https://lite.duckduckgo.com/lite/";
const GOOGLE_OPENAI = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";

const MAX_SOURCES = 5;          // pages actually given to the model
const CANDIDATES = 8;           // results considered (some fail / are skipped)
const MAX_PER_HOST = Number(process.env.SURF_BROWSE_MAX_PER_HOST) || 2; // variety of sources
const FETCH_TIMEOUT = 6000;     // per page
const READ_PHASE_TIMEOUT = 9000;
const MAX_HTML = 1500000;       // bytes read per page
const PER_SOURCE_CHARS = 6000;  // ~1500 tokens
const TOTAL_SOURCE_CHARS = 30000; // ~7.5k tokens for all sources
const CACHE_TTL = 24 * 3600 * 1000;
const CACHE_MAX = 60;

const log = (msg) => { try { console.log("[surf-fixes/80] " + msg); } catch (e) {} };

// ---------------------------------------------------------------- paths / settings
function userDataDir() {
  if (process.env.SURF_BROWSE_USERDATA) return process.env.SURF_BROWSE_USERDATA;
  try { if (app) return app.getPath("userData"); } catch (e) {}
  return path.join(process.env.APPDATA || ".", "Surf");
}
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return null; }
}
function readUserJson() { return readJson(path.join(userDataDir(), "user.json")) || {}; }
function readUiPrefs() { return readJson(path.join(userDataDir(), "surf-fixes-ui.json")) || {}; }

function inferProvider(id) {
  id = String(id || "").toLowerCase();
  if (id.startsWith("claude")) return "anthropic";
  if (id.startsWith("gemini")) return "google";
  if (/^(gpt|o\d|chatgpt)/.test(id)) return "open-ai";
  return "";
}
function prettyLabel(id) {
  const s = String(id || "");
  const m = s.match(/^claude-([a-z]+)-(\d+)(?:-(\d+))?/i);
  if (m) return "Claude " + m[1][0].toUpperCase() + m[1].slice(1) + " " + m[2] + (m[3] ? "." + m[3] : "");
  if (/^gpt-/i.test(s)) return "GPT-" + s.slice(4).replace(/-([a-z])/g, (x, c) => " " + c.toUpperCase());
  return s;
}
function withChatSuffix(url) {
  url = String(url || "").trim().replace(/\/+$/, "");
  if (!url || /\/chat\/completions$/.test(url)) return url;
  return /\/v\d+$/.test(url) ? url + "/chat/completions" : url + "/v1/chat/completions";
}

// The model the user has selected in Settings > IA (same resolution rules as the renderer + patch 30's
// per-provider key inheritance). Never a hardcoded model.
function resolveModel(userJson) {
  const s = (userJson && userJson.settings) || {};
  const list = Array.isArray(s.model_settings) ? s.model_settings.filter((x) => x && typeof x === "object") : [];
  const id = s.selected_model || (list[0] && list[0].id) || "";
  if (!id) return { error: "no-model" };
  const m = list.find((x) => x.id === id) || null;
  const provider = (m && m.provider) || inferProvider(id);
  const label = (m && (m.label || m.custom_model_name)) || prettyLabel(id);
  if (provider === "custom") {
    let url = m && m.provider_url;
    if (!url) return { error: "no-endpoint", label, id };
    if (m.skip_append_open_ai_suffix !== true) url = withChatSuffix(url);
    return { id, label, provider, model: m.custom_model_name || id, key: m.custom_key || "", url, viaProxy: /^http:\/\/127\.0\.0\.1:\d+\//.test(url) };
  }
  const key = (m && m.custom_key) || (list.find((x) => x.provider === provider && x.custom_key) || {}).custom_key || "";
  if (!key) return { error: "no-key", label, id, provider };
  if (provider === "anthropic") return { id, label, provider, model: id, key, url: `http://${HOST}:${AI_PROXY_PORT}/anthropic/v1/chat/completions`, viaProxy: true };
  if (provider === "open-ai") return { id, label, provider, model: id, key, url: `http://${HOST}:${AI_PROXY_PORT}/openai/v1/chat/completions`, viaProxy: true };
  if (provider === "google") return { id, label, provider, model: id, key, url: GOOGLE_OPENAI, viaProxy: false };
  return { error: "unsupported", label, id, provider };
}

// ---------------------------------------------------------------- HTTP fetch (pages / search)
function netFetch() {
  try { if (electron && electron.net && electron.net.fetch && app && app.isReady()) return electron.net.fetch.bind(electron.net); } catch (e) {}
  return globalThis.fetch;
}
async function fetchText(url, opts = {}) {
  const ctrl = new AbortController();
  const timeout = opts.timeout || FETCH_TIMEOUT;
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await Promise.race([
      netFetch()(url, {
        method: opts.method || "GET",
        body: opts.body,
        headers: Object.assign({ "User-Agent": UA, "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "Accept-Language": "es-ES,es;q=0.9,en;q=0.8" }, opts.headers || {}),
        redirect: "follow",
        signal: ctrl.signal,
      }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), timeout + 200)),
    ]);
    const ct = String(res.headers.get("content-type") || "");
    if (opts.htmlOnly && ct && !/html|xml|text\/plain/i.test(ct)) { try { ctrl.abort(); } catch (e) {} return { status: res.status, skipped: "type:" + ct.split(";")[0] }; }
    // read up to MAX_HTML bytes, then decode with the page charset (fetch's .text() would force UTF-8)
    const chunks = []; let size = 0;
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(Buffer.from(value)); size += value.length;
        if (size >= MAX_HTML) { try { reader.cancel(); } catch (e) {} break; }
      }
    } else {
      chunks.push(Buffer.from(await res.arrayBuffer()));
    }
    const buf = Buffer.concat(chunks);
    let charset = (ct.match(/charset=([\w-]+)/i) || [])[1];
    if (!charset) charset = (buf.subarray(0, 4096).toString("latin1").match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1];
    let text;
    try { text = new TextDecoder(charset || "utf-8").decode(buf); } catch (e) { text = buf.toString("utf8"); }
    return { status: res.status, url: res.url || url, text, contentType: ct };
  } finally { clearTimeout(timer); }
}

// ---------------------------------------------------------------- HTML helpers
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", laquo: "«", raquo: "»", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", copy: "©", reg: "®", trade: "™", euro: "€", middot: "·", bull: "•", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", uuml: "ü", Uuml: "Ü", iquest: "¿", iexcl: "¡", deg: "°" };
function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") { const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(cp); } catch (x) { return ""; } }
    return ENT[e] != null ? ENT[e] : m;
  });
}
const stripTags = (s) => decodeEntities(String(s).replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
function hostname(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }

// DuckDuckGo HTML endpoint: <a class="result__a" href="//duckduckgo.com/l/?uddg=<url>&rut=..">title</a> ... result__snippet
function parseDdgHtml(html) {
  const out = [];
  const re = /<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a[^>]+class="[^"]*result__a|$)/gi;
  let m;
  while ((m = re.exec(html))) {
    let href = decodeEntities(m[1]);
    if (/duckduckgo\.com\/y\.js|ad_domain|ad_provider/i.test(href)) continue; // ads
    const u = href.match(/[?&]uddg=([^&]+)/);
    if (u) { try { href = decodeURIComponent(u[1]); } catch (e) { continue; } }
    if (href.startsWith("//")) href = "https:" + href;
    if (!/^https?:\/\//i.test(href)) continue;
    const sn = m[3].match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|td)>/i);
    out.push({ url: href, title: stripTags(m[2]), snippet: sn ? stripTags(sn[1]) : "" });
  }
  return out;
}
// lite.duckduckgo.com fallback: <a rel="nofollow" href="https://.." class='result-link'>title</a> ... <td class='result-snippet'>
function parseDdgLite(html) {
  const out = [];
  const re = /<a[^>]+href="([^"]+)"[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=class=['"]result-link['"]|$)/gi;
  let m;
  while ((m = re.exec(html))) {
    let href = decodeEntities(m[1]);
    const u = href.match(/[?&]uddg=([^&]+)/);
    if (u) { try { href = decodeURIComponent(u[1]); } catch (e) { continue; } }
    if (href.startsWith("//")) href = "https:" + href;
    if (!/^https?:\/\//i.test(href) || /duckduckgo\.com\/y\.js/i.test(href)) continue;
    const sn = m[3].match(/class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/i);
    out.push({ url: href, title: stripTags(m[2]), snippet: sn ? stripTags(sn[1]) : "" });
  }
  return out;
}

async function searchWeb(q) {
  const errors = [];
  try {
    const r = await fetchText(DDG_HTML + "?q=" + encodeURIComponent(q), { timeout: 7000, headers: { "Referer": "https://html.duckduckgo.com/" } });
    if (r.text) { const res = parseDdgHtml(r.text); if (res.length) return res; errors.push("html:" + r.status + ":0"); }
  } catch (e) { errors.push("html:" + e.message); }
  try {
    const r = await fetchText(DDG_LITE, { method: "POST", timeout: 7000, body: "q=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded", "Referer": "https://lite.duckduckgo.com/" } });
    if (r.text) { const res = parseDdgLite(r.text); if (res.length) return res; errors.push("lite:" + r.status + ":0"); }
  } catch (e) { errors.push("lite:" + e.message); }
  const err = new Error("search failed (" + errors.join(", ") + ")");
  err.code = "search";
  throw err;
}

function pickCandidates(results) {
  const seen = new Set(), perHost = {}, out = [];
  for (const r of results) {
    let key = r.url.replace(/#.*$/, "");
    if (seen.has(key)) continue;
    const h = hostname(r.url);
    if (!h || /(^|\.)duckduckgo\.com$/.test(h)) continue;
    if (/\.(pdf|docx?|xlsx?|pptx?|zip|rar|exe|mp4|mp3)(\?|$)/i.test(r.url)) continue;
    perHost[h] = (perHost[h] || 0) + 1;
    if (perHost[h] > MAX_PER_HOST) continue;
    seen.add(key);
    out.push(r);
    if (out.length >= CANDIDATES) break;
  }
  return out;
}

// Readable text from a page: prefer <article>/<main>, drop scripts/nav/footer/etc., keep headings & list items.
function extractReadable(html) {
  let h = String(html || "");
  const title = stripTags((h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
  const desc = decodeEntities(((h.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i) || h.match(/<meta[^>]+property=["']og:description["'][^>]*content=["']([^"']*)["']/i) || [])[1]) || "").trim();
  h = h.replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|canvas|select|button|picture|video|audio|head)\b[\s\S]*?<\/\1>/gi, " ");
  const pick = (tag) => { const all = h.match(new RegExp("<" + tag + "\\b[\\s\\S]*?<\\/" + tag + ">", "gi")); return all ? all.join("\n") : ""; };
  let body = pick("article");
  if (stripTags(body).length < 600) body = pick("main");
  if (stripTags(body).length < 600) body = (h.match(/<body\b[\s\S]*<\/body>/i) || [h])[0];
  body = body.replace(/<(nav|header|footer|aside|form|menu|dialog)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(h[1-6])[^>]*>/gi, "\n## ").replace(/<\/h[1-6]>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ").replace(/<(br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|tr|table|ul|ol|blockquote|pre|dd|dt|figure)>/gi, "\n")
    .replace(/<t[dh][^>]*>/gi, " | ");
  const lines = decodeEntities(body.replace(/<[^>]+>/g, " ")).split(/\n+/)
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter((l) => l && l !== "-" && l !== "##" && !/^(\| ?)+$/.test(l));
  const seen = new Set(), keep = [];
  for (const l of lines) {
    const k = l.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    if (l.length < 25 && !l.startsWith("##") && !l.startsWith("- ")) continue; // menu crumbs, buttons
    if (/cookie|suscr[ií]bete|subscribe|newsletter|iniciar sesi[oó]n|sign in|log in|aceptar todo|accept all/i.test(l) && l.length < 160) continue;
    keep.push(l);
  }
  return { title, description: desc, text: keep.join("\n") };
}

async function readSources(cands, onProgress) {
  const results = new Array(cands.length).fill(null);
  let finished = 0, good = 0, wake = null;
  const t0 = Date.now();
  // stop waiting early: enough good pages, or >=3 good ones after 3.5 s (don't let one slow site block the answer)
  const enough = () => good >= MAX_SOURCES || (good >= 3 && Date.now() - t0 >= 3500) || finished >= cands.length;
  const early = new Promise((r) => { wake = () => { if (enough()) r(); }; });
  const tick = setTimeout(() => wake(), 3600);
  const tasks = cands.map((c, i) => (async () => {
    try {
      const r = await fetchText(c.url, { htmlOnly: true });
      if (r.skipped || !r.text || r.status >= 400) return;
      const ex = extractReadable(r.text);
      if (ex.text.length < 300 && !ex.description) return;
      results[i] = { url: c.url, title: c.title || ex.title || hostname(c.url), snippet: c.snippet, description: ex.description, text: ex.text };
      good++;
    } catch (e) { /* skip */ } finally { finished++; onProgress && onProgress(finished, cands.length); wake(); }
  })());
  await Promise.race([Promise.allSettled(tasks), early, new Promise((r) => setTimeout(r, READ_PHASE_TIMEOUT))]);
  clearTimeout(tick);
  const chosen = [];
  for (let i = 0; i < cands.length && chosen.length < MAX_SOURCES; i++) if (results[i]) chosen.push(results[i]);
  // top up with search snippets so the model still has something from the best results
  for (let i = 0; i < cands.length && chosen.length < MAX_SOURCES; i++) {
    if (!results[i] && cands[i].snippet && !chosen.some((s) => s.url === cands[i].url)) chosen.push({ url: cands[i].url, title: cands[i].title, snippet: cands[i].snippet, description: "", text: "", snippetOnly: true });
  }
  return chosen;
}

function buildSourceBlock(sources) {
  const n = Math.max(1, sources.length);
  const per = Math.min(PER_SOURCE_CHARS, Math.floor(TOTAL_SOURCE_CHARS / n));
  return sources.map((s, i) => {
    let body = [s.description, s.text || s.snippet].filter(Boolean).join("\n");
    if (body.length > per) body = body.slice(0, per).replace(/\s+\S*$/, "") + " …";
    return `[${i + 1}] ${s.title}\nURL: ${s.url}\n${body}`;
  }).join("\n\n---\n\n");
}

const SYSTEM_PROMPT = [
  "You power the \"Browse for me\" feature of a web browser (like Arc Search). Using ONLY the numbered sources provided, write a scannable summary page that answers the user's query.",
  "Rules:",
  "- Write in the SAME LANGUAGE as the user's query.",
  "- Start with one line: **TL;DR:** followed by a 1–2 sentence direct answer.",
  "- Then 3–6 sections, each with a Markdown heading `## <one fitting emoji> <short title>`, using short, concrete bullet points (facts, numbers, names, dates, prices).",
  "- Use a Markdown table when comparing options, prices, specs or pros/cons.",
  "- End with a section `## 💡 Key takeaways` (title translated to the query's language) with 3–5 bullets.",
  "- Cite sources inline right after each fact with [n] (combine like [1][3]). Never invent facts that are not in the sources; if the sources don't answer something, say so briefly.",
  "- Do NOT add a sources/links list at the end (the page already shows it). No HTML, no preamble, no closing remarks.",
  "- Be concise: about 250–600 words.",
].join("\n");

function buildMessages(q, sources) {
  const today = new Date().toISOString().slice(0, 10);
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: `Query: ${q}\nToday's date: ${today}\n\nSources:\n\n${buildSourceBlock(sources)}` },
  ];
}

// ---------------------------------------------------------------- LLM (OpenAI-compatible SSE)
function streamChat(model, messages, onDelta) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(model.url); } catch (e) { return reject(Object.assign(new Error("URL de modelo no válida"), { code: "llm" })); }
    const body = JSON.stringify({ model: model.model, messages, stream: true });
    const headers = { "content-type": "application/json", "accept": "text/event-stream", "content-length": Buffer.byteLength(body) };
    if (model.key) headers.authorization = "Bearer " + model.key;
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request({ protocol: u.protocol, hostname: u.hostname, port: u.port || (u.protocol === "https:" ? 443 : 80), path: u.pathname + u.search, method: "POST", headers, timeout: 120000 }, (res) => {
      res.setEncoding("utf8");
      if (res.statusCode >= 400) {
        let raw = "";
        res.on("data", (c) => { if (raw.length < 20000) raw += c; });
        res.on("end", () => {
          let msg = raw;
          try { const j = JSON.parse(raw); msg = (j.error && (j.error.message || j.error)) || j.message || raw; } catch (e) {}
          reject(Object.assign(new Error(String(msg).slice(0, 400) || ("HTTP " + res.statusCode)), { code: "llm", status: res.statusCode }));
        });
        return;
      }
      let buf = "", full = "", gotAny = false, nonStream = "";
      res.on("data", (chunk) => {
        if (!gotAny && !/^\s*(data:|:|event:)/.test(buf + chunk) && (buf + chunk).trim().startsWith("{")) { nonStream += chunk; return; }
        gotAny = true;
        buf += chunk;
        let idx;
        while ((idx = buf.search(/\r?\n\r?\n/)) >= 0) {
          const block = buf.slice(0, idx); buf = buf.slice(idx).replace(/^\r?\n\r?\n/, "");
          for (const line of block.split(/\r?\n/)) {
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            try {
              const j = JSON.parse(data);
              if (j.error) { req.destroy(Object.assign(new Error(j.error.message || "error"), { code: "llm" })); return; }
              const d = j.choices && j.choices[0] && ((j.choices[0].delta && j.choices[0].delta.content) || (j.choices[0].message && j.choices[0].message.content));
              if (d) { full += d; onDelta(d); }
            } catch (e) {}
          }
        }
      });
      res.on("end", () => {
        if (nonStream) { // server ignored stream:true
          try { const j = JSON.parse(nonStream); const t = j.choices[0].message.content || ""; full += t; if (t) onDelta(t); } catch (e) {}
        }
        if (!full.trim()) return reject(Object.assign(new Error("El modelo no devolvió texto"), { code: "llm" }));
        resolve(full);
      });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("El modelo tardó demasiado en responder"), { code: "llm" })));
    req.on("error", (e) => reject(Object.assign(e, { code: e.code === "ECONNREFUSED" ? "proxy" : (e.code || "llm") })));
    req.end(body);
  });
}

// ---------------------------------------------------------------- pipeline + jobs + cache
// Navigational query ("github", "el pais", "youtube.com") typed while "Navegar por mí" is the DEFAULT engine:
// if the top result is that site, go straight there — no page reading, no model call, no tokens.
function navTarget(q, results) {
  const s = String(q || "").trim().toLowerCase();
  if (!s || s.split(/\s+/).length > 2 || s.length > 40) return null;
  const token = s.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\s+/g, "").replace(/\/.*$/, "");
  if (!/^[\p{L}\p{N}.-]{2,40}$/u.test(token)) return null;
  const top = results[0];
  if (!top) return null;
  const h = hostname(top.url).toLowerCase();
  const label = token.replace(/\.[a-z]{2,}$/, "");
  const parts = h.split(".");
  if (h === token || h.startsWith(label + ".") || parts.slice(0, -1).includes(label)) {
    try { const u = new URL(top.url); return u.origin + (u.pathname.split("/").length <= 3 ? u.pathname : "/"); } catch (e) { return null; }
  }
  return null;
}

async function runPipeline(q, model, emit, opts = {}) {
  emit("status", { step: "search" });
  const results = await searchWeb(q);
  if (opts.nav) {
    const target = navTarget(q, results);
    if (target) return { redirect: target };
  }
  const cands = pickCandidates(results);
  if (!cands.length) throw Object.assign(new Error("Sin resultados"), { code: "noresults" });
  emit("status", { step: "read", total: Math.min(cands.length, MAX_SOURCES) });
  emit("candidates", cands.slice(0, MAX_SOURCES).map((c) => ({ url: c.url, title: c.title, domain: hostname(c.url) })));
  const sources = await readSources(cands, (done, total) => emit("progress", { done, total }));
  if (!sources.length) throw Object.assign(new Error("No se pudo leer ninguna fuente"), { code: "nosources" });
  const pub = sources.map((s, i) => ({ n: i + 1, url: s.url, title: s.title, domain: hostname(s.url), snippet: (s.description || s.snippet || "").slice(0, 220), snippetOnly: !!s.snippetOnly }));
  emit("sources", pub);
  emit("status", { step: "write" });
  const answer = await streamChat(model, buildMessages(q, sources), (d) => emit("delta", { t: d }));
  return { answer, sources: pub };
}

const normQ = (q) => String(q || "").toLowerCase().replace(/\s+/g, " ").trim();
let cache = null, cacheTimer = null;
function cacheFile() { return path.join(userDataDir(), "surf-fixes-browse-cache.json"); }
function loadCache() {
  if (cache) return cache;
  cache = new Map();
  const j = readJson(cacheFile());
  if (j && Array.isArray(j.entries)) for (const e of j.entries) if (e && e.key && Date.now() - e.ts < CACHE_TTL) cache.set(e.key, e);
  return cache;
}
function saveCacheSoon() {
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => {
    try {
      const entries = [...loadCache().values()].filter((e) => Date.now() - e.ts < CACHE_TTL).sort((a, b) => b.ts - a.ts).slice(0, CACHE_MAX);
      const tmp = cacheFile() + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, entries }));
      fs.renameSync(tmp, cacheFile());
    } catch (e) { log("cache save failed: " + e.message); }
  }, 1000);
  if (cacheTimer.unref) cacheTimer.unref();
}

const jobs = new Map(); // key -> { events: [], subs: Set, done }
function startJob(key, q, model, opts = {}) {
  const job = { events: [], subs: new Set(), done: false };
  jobs.set(key, job);
  const emit = (event, data) => { const ev = { event, data }; job.events.push(ev); for (const s of job.subs) s(ev); };
  emit("model", { label: model.label, id: model.id });
  const t0 = Date.now();
  runPipeline(q, model, emit, opts).then((r) => {
    if (r.redirect) {
      loadCache().set(key, { key, q, redirect: r.redirect, ts: Date.now() }); saveCacheSoon();
      emit("redirect", { url: r.redirect });
      log("navigational query -> direct redirect (no model call)");
      return;
    }
    const entry = { key, q, model: model.label, modelId: model.id, answer: r.answer, sources: r.sources, ts: Date.now() };
    loadCache().set(key, entry); saveCacheSoon();
    emit("done", { cached: false, ts: entry.ts, ms: Date.now() - t0 });
    log("answer ready in " + (Date.now() - t0) + " ms (" + r.sources.length + " sources, model " + model.id + ")");
  }).catch((e) => {
    log("failed: " + (e.code || "") + " " + String(e.message).slice(0, 200));
    emit("fail", { code: e.code || "error", status: e.status || 0, message: String(e.message || e).slice(0, 400) });
  }).finally(() => { job.done = true; setTimeout(() => { if (jobs.get(key) === job) jobs.delete(key); }, 2000); });
  return job;
}

// ---------------------------------------------------------------- HTTP server
const STATIC_DIR = path.join(__dirname, "browse");
function readStatic(name) { return fs.readFileSync(path.join(STATIC_DIR, name), "utf8"); }
const FAVICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="#ff4f9a" d="M32 4l6.5 18.5L57 29l-18.5 6.5L32 54l-6.5-18.5L7 29l18.5-6.5z"/><path fill="#ffb84f" d="M52 42l2.4 6.6L61 51l-6.6 2.4L52 60l-2.4-6.6L43 51l6.6-2.4z"/></svg>';

function hostOk(req) {
  const h = String(req.headers.host || "").toLowerCase();
  return h === `${HOST}:${PORT}` || h === `localhost:${PORT}`;
}
function sameOrigin(req) {
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.origin;
  if (origin && origin !== `http://${HOST}:${PORT}` && origin !== `http://localhost:${PORT}`) return false;
  return true;
}
const SEC_HEADERS = { "x-frame-options": "DENY", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store" };

function themeInfo() {
  const uj = readUserJson();
  const ui = readUiPrefs();
  return {
    style: (uj.settings && uj.settings.app_style) || "",
    preset: ui.theme_preset && ui.theme_preset !== "nothing" ? ui.theme_preset : "default",
    customCss: ui.theme_preset === "custom" ? String(ui.custom_css || "").slice(0, 100000) : "",
    lang: require("./lib/ui-lang.js").uiLang(ui),
  };
}

function servePage(req, res, url) {
  const q = (url.searchParams.get("q") || "").replace(/^\s*\?+\s*/, "").trim().slice(0, 500);
  const site = req.headers["sec-fetch-site"];
  const autostart = !site || site === "none" || site === "same-origin";
  const th = themeInfo();
  const nonce = require("crypto").randomBytes(16).toString("base64");
  const model = resolveModel(readUserJson());
  const cfg = {
    q, autostart, lang: th.lang, style: th.style, preset: th.preset,
    model: model.error ? { error: model.error, label: model.label || model.id || "" } : { label: model.label, id: model.id },
  };
  const json = JSON.stringify(cfg).replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, "");
  let html = readStatic("page.html")
    .replace("/*__CSS__*/", readStatic("page.css"))
    .replace("/*__CUSTOM_CSS__*/", th.customCss.replace(/<\/style/gi, "<\\/style"))
    .replace("/*__CONFIG__*/null", json)
    .replace("/*__JS__*/", readStatic("page.js"))
    .replace(/__NONCE__/g, nonce)
    .replace("__TITLE__", (q ? "✨ " + q : "✨ Navegar por mí").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c])))
    .replace("__LANG__", th.lang);
  res.writeHead(200, Object.assign({
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src https: data: http://${HOST}:${PORT}; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
  }, SEC_HEADERS));
  res.end(html);
}

function serveStream(req, res, url) {
  const q = (url.searchParams.get("q") || "").replace(/^\s*\?+\s*/, "").trim().slice(0, 500);
  const fresh = url.searchParams.get("fresh") === "1";
  const nav = url.searchParams.get("nav") === "1"; // opened as the default search engine (not via "?")
  res.writeHead(200, Object.assign({ "content-type": "text/event-stream; charset=utf-8", "connection": "keep-alive" }, SEC_HEADERS));
  const send = (ev) => { try { res.write(`event: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`); } catch (e) {} };
  const end = () => { try { res.end(); } catch (e) {} };
  if (!q) { send({ event: "fail", data: { code: "empty", message: "" } }); return end(); }
  const model = resolveModel(readUserJson());
  if (model.error) {
    // as default engine without a usable model: behave like a normal search engine instead of an error page
    if (nav && (model.error === "no-key" || model.error === "no-model")) { send({ event: "redirect", data: { url: "https://duckduckgo.com/?q=" + encodeURIComponent(q) } }); return end(); }
    send({ event: "fail", data: { code: model.error, label: model.label || model.id || "", message: "" } }); return end();
  }
  const key = model.id + "\n" + (nav ? "nav\n" : "") + normQ(q);
  if (!fresh) {
    const hit = loadCache().get(key);
    const running = jobs.get(key);
    if (hit && hit.redirect && Date.now() - hit.ts < CACHE_TTL) { send({ event: "redirect", data: { url: hit.redirect } }); return end(); }
    if (hit && hit.answer != null && Date.now() - hit.ts < CACHE_TTL && !(running && !running.done)) {
      send({ event: "model", data: { label: hit.model, id: hit.modelId } });
      send({ event: "sources", data: hit.sources });
      send({ event: "delta", data: { t: hit.answer } });
      send({ event: "done", data: { cached: true, ts: hit.ts } });
      return end();
    }
  }
  let job = jobs.get(key);
  if (job && fresh && job.done) job = null;
  if (!job) job = startJob(key, q, model, { nav });
  for (const ev of job.events) send(ev);
  if (job.done) return end();
  const sub = (ev) => { send(ev); if (ev.event === "done" || ev.event === "fail" || ev.event === "redirect") { job.subs.delete(sub); end(); } };
  job.subs.add(sub);
  const ping = setInterval(() => { try { res.write(": ping\n\n"); } catch (e) {} }, 15000);
  req.on("close", () => { clearInterval(ping); job.subs.delete(sub); }); // the job keeps running and gets cached
}

function handler(req, res) {
  try {
    if (!hostOk(req)) { res.writeHead(421); return res.end(); }
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    if (req.method !== "GET") { res.writeHead(405); return res.end(); }
    if (url.pathname === "/buscar" || url.pathname === "/") return servePage(req, res, url);
    if (url.pathname === "/api/stream") {
      if (!sameOrigin(req)) { res.writeHead(403); return res.end(); }
      return serveStream(req, res, url);
    }
    if (url.pathname === "/favicon.ico" || url.pathname === "/favicon.svg") {
      res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "max-age=86400" });
      return res.end(FAVICON);
    }
    res.writeHead(404); res.end();
  } catch (e) {
    log("handler error: " + e.message);
    try { res.writeHead(500); res.end(); } catch (x) {}
  }
}

let server = null;
function start() {
  if (server) return server;
  server = http.createServer(handler);
  server.on("error", (e) => log("server error (port " + PORT + "): " + e.message));
  server.listen(PORT, HOST, () => log("listening on http://" + HOST + ":" + PORT));
  if (server.unref) server.unref();
  return server;
}

if (!process.env.SURF_BROWSE_NO_AUTOSTART) start();

module.exports = { _fetchText: fetchText, navTarget, start, resolveModel, parseDdgHtml, parseDdgLite, extractReadable, pickCandidates, buildMessages, buildSourceBlock, streamChat, runPipeline, withChatSuffix, prettyLabel, _jobs: jobs, _cache: () => loadCache(), PORT };
