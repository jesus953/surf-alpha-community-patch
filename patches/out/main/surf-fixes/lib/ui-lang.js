"use strict";
// Shared UI-language helper for the surf-fixes modules (not loaded on its own: intercept.js only loads *.js in the
// parent folder). <userData>/surf-fixes-ui.json {language:"es"|"en"} wins once the user picks a language in
// Settings -> General; until then the language follows the system: Spanish if the locale starts with "es",
// English otherwise.
const { app } = require("electron");
const fs = require("fs");
const path = require("path");

function systemLang() {
  let loc = "";
  try { if (app.isReady()) loc = app.getLocale() || ""; } catch (e) {}
  if (!loc) { try { const l = app.getPreferredSystemLanguages(); loc = (l && l[0]) || ""; } catch (e) {} }
  if (!loc) { try { loc = Intl.DateTimeFormat().resolvedOptions().locale || ""; } catch (e) {} }
  return /^es/i.test(String(loc)) ? "es" : "en";
}
const explicitLang = (ui) => (ui && (ui.language === "es" || ui.language === "en") ? ui.language : null);
const uiLang = (ui) => explicitLang(ui) || systemLang();
function readUiFile() {
  try { return JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "surf-fixes-ui.json"), "utf8")) || {}; } catch (e) { return {}; }
}
const currentLang = () => uiLang(readUiFile());

module.exports = { systemLang, explicitLang, uiLang, currentLang };
