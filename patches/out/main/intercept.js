"use strict";
// Surf fixes loader. Runs before bytecode-loader/index.jsc (see index.js).
// Loads every out/main/surf-fixes/*.js in name order; a failing module never blocks startup.
const fs = require("fs");
const path = require("path");

const dir = path.join(__dirname, "surf-fixes");
let files = [];
try {
  files = fs.readdirSync(dir).filter((f) => f.endsWith(".js")).sort();
} catch (e) {}

for (const f of files) {
  const t0 = Date.now();
  try {
    require(path.join(dir, f));
    console.log("[surf-fixes] loaded " + f + " in " + (Date.now() - t0) + " ms");
  } catch (e) {
    try { console.error("[surf-fixes] failed to load " + f + ": " + ((e && e.stack) || e)); } catch (_) {}
  }
}
