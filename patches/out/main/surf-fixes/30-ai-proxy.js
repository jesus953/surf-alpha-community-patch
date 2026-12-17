"use strict";
// Surf patch 30 — local AI proxy for current OpenAI / Anthropic models.
//
// Surf's native addon (@horizon/backend) only knows a fixed list of 2024-era model ids, and its
// built-in Anthropic client fails on any content block without a `text` field (Claude 5 models
// return `thinking` blocks by default). Its "custom provider" path, however, posts plain
// OpenAI-compatible Chat Completions (stream true/false) to any URL with `Authorization: Bearer <key>`.
// The renderer patch maps the new models to that path pointing at this proxy:
//
//   POST http://127.0.0.1:47654/anthropic/v1/chat/completions -> Anthropic Messages API (official SDK)
//   POST http://127.0.0.1:47654/openai/v1/chat/completions    -> https://api.openai.com/v1/chat/completions
//
// The proxy keeps no secrets: the caller's key travels in the request. It binds to 127.0.0.1 only and
// refuses browser-originated requests (anything carrying an Origin header).

const http = require("http");

const PORT = Number(process.env.SURF_AI_PROXY_PORT) || 47654;
const HOST = "127.0.0.1";
const ANTHROPIC_MAX_TOKENS = 32000; // always streamed upstream, so a large cap does not risk HTTP timeouts
// Server-side refusal fallback (`fallbacks: "default"`) is offered on these models (not on Haiku).
const FALLBACK_MODELS = new Set(["claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

const log = (...a) => console.log("[surf-ai-proxy]", ...a);

let AnthropicCtor = null;
function anthropicClient(apiKey) {
  if (!AnthropicCtor) {
    const mod = require("@anthropic-ai/sdk");
    AnthropicCtor = mod.Anthropic || mod.default || mod;
  }
  // Explicit baseURL/authToken so stray ANTHROPIC_* environment variables on the PC are never picked up.
  return new AnthropicCtor({
    apiKey, authToken: null, baseURL: process.env.SURF_ANTHROPIC_BASE_URL || "https://api.anthropic.com",
    maxRetries: 2, timeout: 10 * 60 * 1000,
  });
}

function bearer(req) {
  const h = req.headers.authorization || "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch (e) { reject(e); }
    });
    req.on("error", reject);
  });
}

function sendError(res, status, message, type = "api_error") {
  if (res.headersSent) return;
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: { message: String(message || "error"), type } }));
}

// ---------- OpenAI Chat Completions request -> Anthropic Messages request ----------
function toAnthropicParams(body) {
  const system = [];
  const messages = [];
  for (const m of Array.isArray(body.messages) ? body.messages : []) {
    const parts = typeof m.content === "string" ? [{ type: "text", text: m.content }] : Array.isArray(m.content) ? m.content : [];
    if (m.role === "system" || m.role === "developer") {
      for (const p of parts) if (p && p.type === "text" && p.text) system.push(p.text);
      continue;
    }
    const role = m.role === "assistant" ? "assistant" : "user";
    const content = [];
    for (const p of parts) {
      if (!p) continue;
      if (p.type === "text") {
        if (p.text) content.push({ type: "text", text: p.text });
      } else if (p.type === "image_url") {
        const url = (p.image_url && p.image_url.url) || "";
        const dm = /^data:([^;,]+);base64,(.*)$/s.exec(url);
        if (dm && IMAGE_TYPES.has(dm[1].toLowerCase())) {
          content.push({ type: "image", source: { type: "base64", media_type: dm[1].toLowerCase(), data: dm[2] } });
        } else if (/^https?:\/\//i.test(url)) {
          content.push({ type: "image", source: { type: "url", url } });
        }
      }
    }
    if (!content.length) continue;
    const last = messages[messages.length - 1];
    if (last && last.role === role) last.content.push(...content);
    else messages.push({ role, content });
  }
  if (!messages.length || messages[0].role !== "user") messages.unshift({ role: "user", content: [{ type: "text", text: "Hola." }] });
  // Current Claude models reject a trailing assistant turn (prefill), so never end on one.
  if (messages[messages.length - 1].role === "assistant") messages.push({ role: "user", content: [{ type: "text", text: "Continúa." }] });

  const rf = body.response_format;
  if (rf && typeof rf === "object" && (rf.type === "json_object" || rf.type === "json_schema")) {
    const schema = rf.json_schema && rf.json_schema.schema ? "\n" + JSON.stringify(rf.json_schema.schema) : "";
    system.push("Responde únicamente con un objeto JSON válido, sin texto adicional." + schema);
  }

  const params = { model: String(body.model || ""), max_tokens: ANTHROPIC_MAX_TOKENS, messages };
  if (system.length) params.system = system.join("\n\n");
  return params;
}

function chunk(id, model, delta, finish = null) {
  return "data: " + JSON.stringify({
    id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  }) + "\n\n";
}

const FINISH = { end_turn: "stop", stop_sequence: "stop", max_tokens: "length", refusal: "content_filter", pause_turn: "stop", tool_use: "stop" };
const REFUSAL_NOTE = "\n\n_(Claude ha declinado responder a esta solicitud.)_";

async function handleAnthropic(req, res, body) {
  const apiKey = bearer(req);
  if (!apiKey) return sendError(res, 401, "Falta la API key de Anthropic (configúrala en Ajustes → IA).", "authentication_error");
  const params = toAnthropicParams(body);
  const wantStream = body.stream === true;
  const client = anthropicClient(apiKey);
  const stream = FALLBACK_MODELS.has(params.model)
    ? client.beta.messages.stream({ ...params, betas: [FALLBACK_BETA], fallbacks: "default" })
    : client.messages.stream(params);
  res.on("close", () => { if (!res.writableFinished) { try { stream.abort(); } catch {} } });

  const id = "chatcmpl-surf-" + Date.now().toString(36);
  let text = "";
  let stopReason = null;
  let started = false;
  const start = () => {
    if (started || !wantStream) return;
    started = true;
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    res.write(chunk(id, params.model, { role: "assistant", content: "" }));
  };
  try {
    for await (const ev of stream) {
      if (ev.type === "content_block_delta" && ev.delta && ev.delta.type === "text_delta") {
        start();
        text += ev.delta.text;
        if (wantStream) res.write(chunk(id, params.model, { content: ev.delta.text }));
      } else if (ev.type === "message_delta" && ev.delta && ev.delta.stop_reason) {
        stopReason = ev.delta.stop_reason;
      }
      // thinking / signature / fallback blocks are intentionally not forwarded
    }
  } catch (err) {
    const status = err && err.status ? err.status : 502;
    const msg = (err && err.error && err.error.error && err.error.error.message) || (err && err.message) || "Error de Anthropic";
    const type = (err && err.error && err.error.error && err.error.error.type) || "api_error";
    log("anthropic error", status, type, msg);
    if (!res.headersSent) return sendError(res, status, msg, type);
    res.write("data: " + JSON.stringify({ error: { message: msg, type } }) + "\n\n");
    return res.end();
  }
  if (stopReason === "refusal") {
    text += REFUSAL_NOTE;
    if (wantStream) { start(); res.write(chunk(id, params.model, { content: REFUSAL_NOTE })); }
  }
  const finish = FINISH[stopReason] || "stop";
  if (wantStream) {
    start();
    res.write(chunk(id, params.model, {}, finish));
    res.end("data: [DONE]\n\n");
  } else {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      id, object: "chat.completion", created: Math.floor(Date.now() / 1000), model: params.model,
      choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: finish }],
    }));
  }
}

async function handleOpenAI(req, res, body) {
  const key = bearer(req);
  if (!key) return sendError(res, 401, "Falta la API key de OpenAI (configúrala en Ajustes → IA).", "authentication_error");
  for (const k of Object.keys(body)) if (body[k] === null) delete body[k]; // e.g. "response_format": null
  // GPT-5+/o-series reject max_tokens with 400 "Unsupported parameter ... use 'max_completion_tokens' instead"
  if (/^(gpt-[5-9]|o\d)/i.test(String(body.model || "")) && body.max_tokens !== undefined) {
    if (body.max_completion_tokens === undefined) body.max_completion_tokens = body.max_tokens;
    delete body.max_tokens;
  }
  const ac = new AbortController();
  res.on("close", () => { if (!res.writableFinished) ac.abort(); });
  let upstream;
  try {
    upstream = await fetch(process.env.SURF_OPENAI_URL || "https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + key },
      body: JSON.stringify(body),
      signal: ac.signal,
    });
  } catch (err) {
    return sendError(res, 502, "No se pudo contactar con OpenAI: " + (err && err.message));
  }
  res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") || "application/json" });
  if (!upstream.ok) log("openai status", upstream.status);
  try {
    for await (const part of upstream.body) res.write(part);
  } catch (err) {
    if (!ac.signal.aborted) log("openai stream error", err && err.message);
  }
  res.end();
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.headers.origin) return sendError(res, 403, "forbidden", "permission_error");
    const url = (req.url || "").split("?")[0];
    if (req.method === "GET" && url === "/health") {
      res.writeHead(200, { "content-type": "text/plain" });
      return res.end("surf-ai-proxy ok");
    }
    if (req.method !== "POST") return sendError(res, 405, "method not allowed", "invalid_request_error");
    let body;
    try { body = await readJson(req); } catch { return sendError(res, 400, "invalid JSON body", "invalid_request_error"); }
    if (url === "/anthropic/v1/chat/completions") return await handleAnthropic(req, res, body);
    if (url === "/openai/v1/chat/completions") return await handleOpenAI(req, res, body);
    return sendError(res, 404, "unknown route " + url, "not_found_error");
  } catch (err) {
    log("unexpected", err && err.stack);
    sendError(res, 500, err && err.message);
  }
});
server.on("error", (err) => log("listen error", err && err.code, "- los modelos nuevos no funcionarán hasta liberar el puerto", PORT));
server.listen(PORT, HOST, () => log("listening on", HOST + ":" + PORT));

module.exports = { server, toAnthropicParams, PORT };
