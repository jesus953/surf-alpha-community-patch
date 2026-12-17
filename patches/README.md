# patches/

The patch's own source files, byte-for-byte as they ship inside `resources\app.asar` of v2.3:

- `out/main/index.js` — Surf's entry point with the one added `require("./intercept.js")` line.
- `out/main/intercept.js` — loads `surf-fixes/*.js` in order before Surf's bytecode.
- `out/main/surf-fixes/` — all patch modules, preloads and pages (`lib/` holds shared helpers that are not loaded on their own).
- `out/renderer/surf-i18n.js` — Spanish/English translation table for the UI.

These files alone are not a working Surf: they need Deta's alpha plus the edits listed in
[`../docs/PATCHES.md`](../docs/PATCHES.md). Use the installer from Releases.

Licence: MIT (see [`../LICENSE`](../LICENSE)); `out/main/index.js` is Deta's file with one added line (see [`../NOTICE`](../NOTICE)).
