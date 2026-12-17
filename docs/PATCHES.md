# Patch catalogue

How the patch works and what each part changes. Deta's code is not reproduced here; edits to Deta files are
described only.

## How it is loaded

Surf 0.5.18's main process is V8 bytecode (`out/main/index.jsc`, tied to Electron 37.2.6 / V8 13.8), so it cannot
be edited. Instead `out/main/index.js` (3 lines in the original) gets one extra line, `require("./intercept.js")`,
before the bytecode loader. `intercept.js` loads every `out/main/surf-fixes/*.js` in name order; a failing module
never blocks startup. From there the patches hook `app`, `session`, `child_process`, `http(s).request`,
`ipcMain` and `webContents`. A preload of our own (`surf-fixes/preload/ui-preload.js`) handles themes and UI tweaks
on Surf's own pages.

All sources in [`../patches/`](../patches/) are exactly the files shipped in the v2.3 `app.asar`.

## Main-process modules (`out/main/surf-fixes/`)

| File | What it does |
|---|---|
| `10-backend.js` | Diagnostic log (`logs/main.log`, 2 × 2 MB); answers the dead activation check locally (`fastActivationCheck`); single-instance fix so a second launch doesn't kill the engine (`secondaryExitEarly`, `zombieGuard`); engine watchdog (`backendWatchdog`); `english_small` search model (`embeddingModel`, old index moved to `index.usearch.bak-<mode>`, multilingual cache deleted with `pruneUnusedModels`); 2 ONNX threads via `ort_config` metadata in the cached model + `ORT_LOAD_CONFIG_FROM_MODEL=1` (`backendThreads`); `RAYON_NUM_THREADS` 1–2 (`backendBatchThreads`); below-normal priority (`backendLowPriority`); optional affinity (`backendCores`); engine log level (`backendRustLog`, default `info,ort=warn`; the old automatic `debug,ort=warn` is migrated); startup cache clean-up (`startupCleanup`); Surf's global `taskkill /IM surf-backend.exe` scoped to this profile's engine only (surf-fix-43). |
| `22-external-and-ext-diag.js` | Links to external apps (`tidal://`, `mailto:`…) ask first and remember the answer (`external-protocols.json`); extension service-worker console and start-failure logging; options-page window fallback. |
| `24-local-pdf.js` | `file://…pdf` in a tab → Surf's own PDF viewer (Electron has no PDF plugin). |
| `30-ai-proxy.js` | Local bridge on `127.0.0.1:47654` (OpenAI-compatible `/openai/v1/chat/completions` and `/anthropic/v1/chat/completions` through the official Anthropic SDK). Keeps no secrets, rejects requests with an `Origin` header. Renames `max_tokens` → `max_completion_tokens` for GPT-5+/o-series. |
| `31-ui-tweaks.js` | Themes and settings store (`surf-fixes-ui.json`; an unknown/removed preset falls back to Default; `language` is only stored once the user picks one), YouTube cleaner (CSS per webContents), collapsible top bar (double-click maximise + manual drag over IPC), Settings-window glass (copies the current Surf wallpaper to `userData/surf-fixes-desktop-bg.*` so the Settings page can blur it). |
| `32-yt-transcript.js` | Local YouTube shim on `127.0.0.1:47656`: the engine's player URL points here; it fetches captions with a mobile client and falls back to capturing the caption request from an open tab. |
| `35-clean-ua.js` | Plain Chrome user agent (removes `Surf/` and `Electron/`); surf-fix-46: Firefox UA + no `userAgentData` on `accounts.google.com` only (`google_login_ua`). |
| `40-idb-compact.js` | Startup compaction of the UI's IndexedDB, tab-history cap (YouTube 3 entries, others 100), downscaled desktop images, drag-and-drop from Explorer fix. |
| `45-note-export.js` | "Export to…" for notes: one Save dialog; PDF (A4, print rules, no split tables), Markdown (DOM → GFM) or single-file HTML; rendered in a hidden window with the requesting session. |
| `60-i18n.js`, `60-i18n-main.json` | Spanish/English for native menus and dialogs; language switch in Settings → General. |
| `lib/ui-lang.js` | Shared helper (not loaded on its own): the UI language is the user's choice in `surf-fixes-ui.json`, otherwise the system language (`app.getLocale()`, then the OS preferred languages): Spanish if it starts with `es`, English otherwise. |
| `70-telemetry.js` | Telemetry/Amplitude cut; auto-updater neutralised; ad-block engine cached weekly (`adblocker-engine.bin`); `webRequest` safety net composed with other listeners (never blocks `chrome-extension://`); default-browser polling throttled; surf-fix-51: ad-block `$redirect` answers turned into cancels (Electron 37 crash), `adblock_redirects` to restore. |
| `80-browse-for-me.js` + `browse/` | `? question` in the address bar → answer page on `127.0.0.1:47655` using DuckDuckGo results and the selected model; "Browse for me ✨ (AI)" search engine. |
| `preload/ui-preload.js` | Renderer side: theme CSS (Default, OLED, High contrast, Glass 1, Glass 2, custom), Advanced settings (memory saver `tab_saver_minutes`), note-export bridge, AI settings hint. |
| `preload/i18n-preload.js` | Language bridge for Surf's own pages. |
| `preload/google-login-preload.js` | Removes `navigator.userAgentData` on Google sign-in while the Firefox UA is active. |

`out/renderer/surf-i18n.js` is the runtime translation table for the UI (both directions, ES ↔ EN), with a loop
breaker so it never fights the note editor.

## Edits to Deta files inside `app.asar` (described, not included)

| File | Change |
|---|---|
| `out/main/index.js` | `require("./intercept.js")` added before the bytecode loader. |
| `out/preload/setup.js` | Onboarding without Deta: activation/sign-up return a local `surf-bypass` key and store it in the user config; the "check your e-mail" step continues by itself. |
| `out/renderer/*.html` | Load `surf-i18n.js`. |
| `out/renderer/assets/index-*.js` | Current Claude/GPT models added to the model list, routed to the local bridge. |
| `out/renderer/assets/main-*.js` | Note save debounce 500 ms → 2 s; 20 s timeout on tab preparation; lazy "active tab" context (prepared only when the AI needs it, `lazy_tab_context`); "Export to…" in both note menus (toasts in the UI language); "Browse for me" engine; Automatic Filename Cleanup keeps the cleaned name. |
| `out/renderer/assets/settings-*.js` | "Prepare tab context only when asking" toggle in Settings → Advanced. |
| `out/renderer/assets/env-*.js`, `ImportStepDescription-*.js` | "Browse for me" URL; error logging. |
| `node_modules/electron-chrome-extensions` | Permissions persisted; pop-up size race; `tabs.getCurrent` in pop-ups; options pages in their own window; no `Object.freeze(chrome)`. |
| `node_modules/electron-chrome-web-store` | Extension install check against Deta's dead server skipped. |
| `node_modules/@ghostery/adblocker-electron` | Each YouTube scriptlet wrapped in its own scope, injected per frame, de-duplicated; per-site skip (`adblock_no_scriptlets`). |
| `node_modules/sharp/lib/constructor.js` | `useExifOrientation: true`. |

## Binary patches

| File | Change |
|---|---|
| `resources/bin/surf-backend.exe` (unpacked) | 1 byte: fastembed's default batch size `unwrap_or(256)` → 16 (`b8 00 01 00 00` → `b8 10 00 00 00` at file offset `0x43430`). SHA-256 patched: `7e9db12ef11e8525d93a82a3215b450949197e41b87964b8848177f9769879dc`. |
| `node_modules/@horizon/backend/index.node` (unpacked) | The YouTube player URL literal (3 occurrences) → `http://127.0.0.1:47656//youtubei/v1/player` (same length). |

## Settings files (in `%APPDATA%\Surf`)

- `surf-fixes.json` → `{"config": {...}}`: `embeddingModel`, `pruneUnusedModels`, `backendWatchdog`, `backendThreads`,
  `backendBatchThreads`, `backendCores`, `backendLowPriority`, `backendRustLog`, `startupCleanup`, `zombieGuard`,
  `secondaryExitEarly`, `fastActivationCheck`; top-level switches such as `google_login_ua`, `adblock_redirects`,
  `adblock_no_scriptlets`.
- `surf-fixes-ui.json`: `theme_preset`, `custom_css`, `collapsible_topbar`, `youtube_clean`, `youtube_norecs`,
  `language`, `tab_saver_minutes`.

## Local ports

`47654` AI bridge · `47655` AI search page · `47656` YouTube shim · random port for the local activation answer.
All bound to `127.0.0.1`.
