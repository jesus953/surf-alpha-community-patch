"use strict";
// Surf fix 45: "Exportar a…" in a note's menu (sidebar and full-screen note). One save dialog; the chosen type decides
// the format: PDF (A4, same look as the notes editor), Markdown or a standalone HTML page.
// The note body is Surf's own tiptap HTML (userData/sffs_backend/resources/<id>); it is laid out in a hidden window that
// uses Surf's editor stylesheet, then printed (PDF), converted in that page (Markdown) or serialized (HTML).
const { app, ipcMain, dialog, BrowserWindow } = require("electron");
const fs = require("fs");
const os = require("os");
const path = require("path");
const log = (lvl, m) => { try { (global.__surfFixes && global.__surfFixes.log || console.log)(lvl, "[surf-fixes/45] " + m); } catch (e) {} };

const ASSETS = path.join(app.getAppPath(), "out", "renderer", "assets");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function editorCss() {
  // the notes editor stylesheet is the asset that styles .ProseMirror (index-6fc7535d.css in 0.5.18)
  let names = [];
  try { names = fs.readdirSync(ASSETS).filter((f) => f.endsWith(".css")); } catch (e) {}
  const pick = names.find((f) => f === "index-6fc7535d.css") ||
    names.find((f) => { try { return fs.readFileSync(path.join(ASSETS, f), "utf8").includes(".ProseMirror"); } catch (e) { return false; } });
  return pick ? fs.readFileSync(path.join(ASSETS, pick), "utf8") : "";
}

// Print/readability rules worked out on a real note (NOSE.pdf): tables and rows never split unless a table is taller
// than a page, headings and intro lines stay with what follows, AI-generation wrappers removed (inline-block = unbreakable)
const EXTRA_CSS = `
:root { --theme-border-radius: .7rem; }
@page { size: A4; margin: 16mm 15mm 18mm 15mm; }
html, body { margin: 0; padding: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.editor { height: auto; background: #fff; }
.tiptap { font-size: 15px; }
.tiptap > h1:first-child { margin-top: 0; }
.tiptap h1, .tiptap h2, .tiptap h3, .tiptap p strong { color: var(--color-text) !important; }
.tiptap table { margin: .6em 0 1em; border: 1px solid var(--background-menu-muted); overflow: visible !important; border-collapse: separate; }
.tiptap table td:last-child, .tiptap table th:last-child { border-right: 0; }
.tiptap table tr:last-child td { border-bottom: 0; }
.tiptap h1, .tiptap h2, .tiptap h3, .tiptap h4 { break-after: avoid; page-break-after: avoid; }
.tiptap table { break-inside: avoid; page-break-inside: avoid; }
.tiptap table.surf-tall { break-inside: auto; page-break-inside: auto; }
.tiptap p:has(+ table), .tiptap p:has(+ ul), .tiptap p:has(+ ol) { break-after: avoid; page-break-after: avoid; }
.tiptap tr, .tiptap td, .tiptap th, .tiptap li, .tiptap pre, .tiptap img { break-inside: avoid; page-break-inside: avoid; }
.tiptap td, .tiptap th { position: static !important; }
.tiptap thead, .tiptap tr:first-child { break-after: avoid; }
.tiptap table tr:first-child th:first-child { border-top-left-radius: 8px; }
.tiptap table tr:first-child th:last-child { border-top-right-radius: 8px; }
.tiptap hr { border: 0; border-top: 1px solid var(--background-menu-muted); }
.tiptap code { font-size: .9em; }
.tiptap ol { list-style: decimal; }
.tiptap ol li::marker { color: #373530cc; background: none; }
.tiptap img { max-width: 100%; height: auto; }
@media screen { body { padding: 48px 16px; } .editor { max-width: 820px; margin: 0 auto; } }
`;

const MARK_TALL = `for (const t of document.querySelectorAll(".tiptap table")) if (t.getBoundingClientRect().height > 950) t.classList.add("surf-tall");`;

function cleanBody(html) {
  return String(html)
    .replace(/<\/?(generation|output)\b[^>]*>/gi, "")          // AI-generation wrappers
    .replace(/\sdata-uuid="[^"]*"/g, "")
    .replace(/(<p>\s*<\/p>\s*)+$/i, "");                         // trailing empty paragraph
}

function pageHtml(title, body, css) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  return `<!doctype html>
<html lang="${EN() ? "en" : "es"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>${css}</style><style>${EXTRA_CSS}</style></head>
<body><div class="editor"><div class="tiptap ProseMirror">${body}</div></div></body></html>`;
}

// Runs inside the export page: tiptap HTML -> Markdown (GFM tables, task lists, nested lists, code blocks)
function toMarkdownInPage() { // serialized with toString(), runs in the export page
  const inline = (n) => Array.from(n.childNodes).map(inl).join("");
  const esc = (t) => t.replace(/([\\*_\[\]<>|])/g, "\\$1");
  function inl(n) {
    if (n.nodeType === 3) return esc(n.nodeValue.replace(/\s+/g, " "));
    if (n.nodeType !== 1) return "";
    const tag = n.tagName.toLowerCase(), t = () => inline(n);
    if (tag === "br") return "  \n";
    if (tag === "strong" || tag === "b") { const x = t(); return x.trim() ? "**" + x + "**" : x; }
    if (tag === "em" || tag === "i") { const x = t(); return x.trim() ? "*" + x + "*" : x; }
    if (tag === "s" || tag === "del" || tag === "strike") return "~~" + t() + "~~";
    if (tag === "code") { const c = n.textContent; const f = c.includes("`") ? "``" : "`"; return f + c + f; }
    if (tag === "a") { const h = n.getAttribute("href") || ""; const x = t(); return h ? "[" + x + "](" + h + ")" : x; }
    if (tag === "img") return "![" + (n.getAttribute("alt") || "") + "](" + (n.getAttribute("src") || "") + ")";
    if (tag === "mark" || tag === "u" || tag === "span" || tag === "sup" || tag === "sub") return t();
    return t();
  }
  function list(el, depth) {
    const ordered = el.tagName === "OL"; let i = Number(el.getAttribute("start") || 1);
    const pad = "   ".repeat(depth); const out = [];
    for (const li of el.children) {
      if (li.tagName !== "LI") continue;
      const task = li.getAttribute("data-type") === "taskItem" || el.getAttribute("data-type") === "taskList";
      let mark = ordered ? (i++) + ". " : "- ";
      if (task) mark = "- [" + (li.getAttribute("data-checked") === "true" ? "x" : " ") + "] ";
      const parts = [], subs = [];
      for (const c of li.childNodes) {
        if (c.nodeType === 1 && (c.tagName === "UL" || c.tagName === "OL")) subs.push(list(c, depth + 1));
        else if (c.nodeType === 1 && c.tagName === "LABEL") continue;
        else parts.push(c.nodeType === 1 && /^(P|DIV)$/.test(c.tagName) ? inline(c) : inl(c));
      }
      out.push(pad + mark + parts.join(" ").trim());
      out.push(...subs);
    }
    return out.join("\n");
  }
  function table(t) {
    const rows = Array.from(t.querySelectorAll("tr")).map((r) => Array.from(r.children).map((c) => inline(c).trim().replace(/\n+/g, " ").replace(/\|/g, "\\|")));
    if (!rows.length) return "";
    const w = Math.max(...rows.map((r) => r.length));
    const line = (r) => "| " + Array.from({ length: w }, (_, k) => r[k] || "").join(" | ") + " |";
    return [line(rows[0]), "| " + Array.from({ length: w }, () => "---").join(" | ") + " |", ...rows.slice(1).map(line)].join("\n");
  }
  function block(n) {
    if (n.nodeType === 3) return n.nodeValue.trim() ? esc(n.nodeValue.trim()) : "";
    if (n.nodeType !== 1) return "";
    const tag = n.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) return "#".repeat(+tag[1]) + " " + inline(n).trim();
    if (tag === "p") return inline(n).trim();
    if (tag === "ul" || tag === "ol") return list(n, 0);
    if (tag === "table") return table(n);
    if (tag === "hr") return "---";
    if (tag === "pre") { const c = n.querySelector("code"); const lang = ((c && c.className) || "").replace(/.*language-(\S+).*/, "$1"); return "```" + (lang && !/\s/.test(lang) && lang !== (c && c.className) ? lang : "") + "\n" + n.textContent.replace(/\n$/, "") + "\n```"; }
    if (tag === "blockquote") return Array.from(n.children).map(block).filter(Boolean).join("\n\n").split("\n").map((l) => "> " + l).join("\n");
    if (tag === "img") return inl(n);
    return Array.from(n.childNodes).map(block).filter(Boolean).join("\n\n");
  }
  const root = document.querySelector(".tiptap");
  const title = document.title.trim();
  let md = Array.from(root.childNodes).map(block).filter(Boolean).join("\n\n");
  if (title && !/^#\s/.test(md)) md = "# " + title + "\n\n" + md;
  return md.replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
const TO_MARKDOWN = "(" + toMarkdownInPage.toString() + ")()";

// surf:// images only exist inside Surf: inline them so the exported file stays complete
const INLINE_IMAGES = `(async () => {
  for (const img of document.querySelectorAll("img[src^='surf:']")) {
    try {
      const b = await (await fetch(img.src)).blob();
      img.src = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
    } catch (e) {}
  }
  return true;
})()`;

function safeName(name) {
  const n = String(name || "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return n || "Nota";
}

const EN = () => require("./lib/ui-lang.js").currentLang() === "en";
async function exportNote(sender, { id, name }) {
  if (!UUID_RE.test(id)) return { error: EN() ? "invalid note" : "nota no válida" };
  const src = path.join(app.getPath("userData"), "sffs_backend", "resources", id);
  if (!fs.existsSync(src)) return { error: EN() ? "the note content was not found (save it and try again)" : "no se encuentra el contenido de la nota (guárdala y vuelve a intentarlo)" };
  const title = safeName(name);
  const owner = BrowserWindow.fromWebContents(sender) || undefined;
  const { canceled, filePath } = await dialog.showSaveDialog(owner, {
    title: EN() ? "Export note" : "Exportar nota",
    defaultPath: path.join(app.getPath("downloads"), title + ".pdf"),
    filters: [
      { name: "PDF", extensions: ["pdf"] },
      { name: "Markdown", extensions: ["md"] },
      { name: EN() ? "Web page (HTML)" : "Página web (HTML)", extensions: ["html"] },
    ],
  });
  if (canceled || !filePath) return { canceled: true };
  let out = filePath;
  if (![".pdf", ".md", ".markdown", ".html", ".htm"].includes(path.extname(filePath).toLowerCase())) out = filePath + ".pdf";
  await renderNote(sender.session, src, title, out);
  log("info", "exported note " + id + " -> " + path.extname(out) + " (" + fs.statSync(out).size + " bytes)");
  return { ok: true, file: path.basename(out), path: out };
}

// writes the note at src (tiptap HTML file) to out; the format follows out's extension
async function renderNote(session, src, title, out) {
  const ext = path.extname(out).toLowerCase();
  const body = cleanBody(fs.readFileSync(src, "utf8"));
  const tmp = path.join(os.tmpdir(), "surf-note-export-" + process.pid + "-" + Date.now() + ".html");
  fs.writeFileSync(tmp, pageHtml(title, body, editorCss()), "utf8");
  const win = new BrowserWindow({
    show: false, width: 900, height: 1270,
    webPreferences: { session, sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true },
  });
  try {
    await win.loadFile(tmp);
    await win.webContents.executeJavaScript("document.fonts.ready.then(() => true)");
    if (ext === ".pdf") {
      await win.webContents.executeJavaScript(MARK_TALL);
      await new Promise((r) => setTimeout(r, 300));
      const pdf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
      fs.writeFileSync(out, pdf);
    } else {
      await win.webContents.executeJavaScript(INLINE_IMAGES);
      if (ext === ".html" || ext === ".htm") {
        const html = await win.webContents.executeJavaScript("'<!doctype html>\\n' + document.documentElement.outerHTML");
        fs.writeFileSync(out, html, "utf8");
      } else {
        fs.writeFileSync(out, await win.webContents.executeJavaScript(TO_MARKDOWN), "utf8");
      }
    }
  } finally {
    try { win.destroy(); } catch (e) {}
    try { fs.unlinkSync(tmp); } catch (e) {}
  }
}

ipcMain.handle("surf-fixes:note-export", async (e, args) => {
  try { return await exportNote(e.sender, args || {}); }
  catch (err) { log("warn", "export failed: " + (err && err.stack || err)); return { error: (err && err.message) || String(err) }; }
});

module.exports = { exportNote, renderNote, cleanBody, pageHtml, TO_MARKDOWN };
