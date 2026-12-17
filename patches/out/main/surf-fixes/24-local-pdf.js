"use strict";
// Surf fix 24: local PDFs (opened from Explorer / "Open with Surf") showed a blank tab.
// Surf shows web PDFs with its own viewer (out/renderer/pdf.html?path=<url>): Electron has no built-in PDF plugin in
// webviews, so Surf catches the PDF download and loads the viewer instead. A file:// PDF never goes through that path,
// so the tab stayed on the raw file:///...pdf URL and rendered nothing. Send those navigations to Surf's viewer.
const { app } = require("electron");
const path = require("path");
const { pathToFileURL } = require("url");
const log = (lvl, m) => { try { (global.__surfFixes && global.__surfFixes.log || console.log)(lvl, "[surf-fixes/24] " + m); } catch (e) {} };

const VIEWER = pathToFileURL(path.join(app.getAppPath(), "out", "renderer", "pdf.html")).href;
const isLocalPdf = (u) => {
  try { const x = new URL(u); return x.protocol === "file:" && /\.pdf$/i.test(x.pathname); } catch (e) { return false; }
};

app.on("web-contents-created", (_e, wc) => {
  if (wc.getType() !== "webview") return;
  wc.on("did-start-navigation", function (details, url, isInPlace, isMainFrame) {
    // Electron 37: the event object carries url/isMainFrame/isSameDocument; the positional args are the old API
    const d = details && typeof details.url === "string" ? details : { url, isMainFrame, isSameDocument: isInPlace };
    if (!d.isMainFrame || d.isSameDocument || !isLocalPdf(d.url)) return;
    // the viewer decodes ?path= twice (URLSearchParams + decodeURIComponent): encode twice so any file name survives
    const target = VIEWER + "?path=" + encodeURIComponent(encodeURIComponent(d.url));
    log("info", "local PDF -> Surf viewer: " + decodeURIComponent(new URL(d.url).pathname).split("/").pop().slice(0, 80));
    setImmediate(() => { try { if (!wc.isDestroyed()) wc.loadURL(target); } catch (e) { log("warn", "loadURL: " + e.message); } });
  });
});
