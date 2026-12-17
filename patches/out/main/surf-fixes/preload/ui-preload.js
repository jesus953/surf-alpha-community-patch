"use strict";
// Surf patch 30 — renderer side of the UI tweaks (registered by ../31-ui-tweaks.js on every session).
// Runs in the isolated world; only touches Surf's own pages (file://…/out/renderer/*.html).
(() => {
  if (location.protocol !== "file:" || !/\/out\/renderer\/[^/]+\.html$/i.test(location.pathname)) return;
  const { ipcRenderer, webFrame } = require("electron");
  const page = location.pathname.split("/").pop().toLowerCase();
  const isMain = page === "index.html";
  const isSettings = page === "settings.html";

  // surf-fix-45: "Exportar a…" in the note menus (main-db9f113c.js) asks main for a save dialog + export
  if (isMain) {
    try {
      require("electron").contextBridge.exposeInMainWorld("__surfNoteExport",
        (id, name) => ipcRenderer.invoke("surf-fixes:note-export", { id: String(id || ""), name: String(name || "") }));
    } catch (e) {}
  }

  // ---------------------------------------------------------------- themes
  const PRESET_CSS = {
    default: "",
    oled: `
html, body { background: #000 !important; }
#app-contents { background-color: #000 !important; } /* surf-fix-24: never hide the user's wallpaper */
.editor, .dark .editor { --background: #000; --background-menu: #111; --background-menu-muted: #171717;
  --color-text: #ececec; --color-text-muted: #9a9a9a; }
#sidebar-right, .sidebar-right, .text-resource-wrapper { background-color: #000 !important; color: #ececec !important; }

/* surf-fix-25: readable notes in dark presets */
.editor h1, .editor h2, .editor h3, .editor h4, .editor h5, .editor h6,
.tiptap h1, .tiptap h2, .tiptap h3, .tiptap h4, .tiptap h5, .tiptap h6 { color: var(--color-text) !important; }
#sidebar-right .bg-white, #sidebar-right .bg-gray-50, #sidebar-right .bg-gray-100 { background-color: #141414 !important; color: inherit !important; }

.note-chat-input.bottom::before { background: linear-gradient(0deg, #050505 80%, rgba(5,5,5,0) 100%) !important; }
.context-controls.bottom::before { background: linear-gradient(to right, rgba(5,5,5,0) 0%, #050505 25%) !important; }
.chat-title { background: #1b1b1b !important; color: #f2f2f2 !important; border-radius: 8px; }
`,
    contrast: `
.editor { --color-text: #000; --color-text-muted: #1f1f1f; --background: #fff; --color-link: #0033cc; --color-link-muted: #002299; }
.dark .editor { --color-text: #fff; --color-text-muted: #e0e0e0; --background: #000; --color-link: #9ec1ff; --color-link-muted: #c4d8ff; }
.editor a, .tiptap a { text-decoration: underline !important; }
:focus-visible { outline: 3px solid #ffbf00 !important; outline-offset: 2px !important; }
`,
    glass1: `
/* surf-fix-28: Cristal 1 (oscuro) — the first dark glass */
#app-contents { --g-bg: rgba(20,20,26,.40); --g-bg2: rgba(24,24,30,.50); --g-fg: #f4f4f6; --g-fg2: #c6c6cc;
  --g-line: rgba(255,255,255,.16); --g-shadow: 0 0 0 1px rgba(255,255,255,.06) inset; --g-solid: rgba(22,22,28,.97);
  background: #101014 var(--background-image, none) center / cover no-repeat !important; }
.sidebar-right { background-color: var(--g-bg) !important; box-shadow: var(--g-shadow) !important;
  backdrop-filter: blur(28px) saturate(1.5) !important; -webkit-backdrop-filter: blur(28px) saturate(1.5) !important; color: var(--g-fg) !important; }
#sidebar-right, .text-resource-wrapper, #sidebar-right .bg-white, #sidebar-right .bg-gray-50, #sidebar-right .bg-gray-100,
#sidebar-right [class*="bg-gray-9"], #left-sidebar [class*="bg-white"] { background-color: transparent !important; color: inherit !important; }
#sidebar-right [class*="border-"] { border-color: var(--g-line) !important; }
.editor, .dark .editor { --background: transparent; --background-menu: rgba(28,28,34,.9); --background-menu-muted: rgba(40,40,48,.9);
  --color-text: var(--g-fg); --color-text-muted: var(--g-fg2); --color-link: #9ec1ff; --color-link-muted: #c4d8ff; }
.editor h1, .editor h2, .editor h3, .editor h4, .editor h5, .editor h6,
.tiptap h1, .tiptap h2, .tiptap h3, .tiptap h4, .tiptap h5, .tiptap h6 { color: #fff !important; }
.note-chat-input.bottom::before, .context-controls.bottom::before { background: none !important; }
.note-chat-input.bottom { background: var(--g-bg2) !important; backdrop-filter: blur(18px) !important; -webkit-backdrop-filter: blur(18px) !important;
  border-top: 1px solid var(--g-line); color: var(--g-fg) !important; }
.chat-title { background: var(--g-bg2) !important; color: var(--g-fg) !important; border-radius: 8px;
  backdrop-filter: blur(12px) !important; -webkit-backdrop-filter: blur(12px) !important; }
#sidebar-right table, #sidebar-right th, #sidebar-right td { border-color: var(--g-line) !important; }

*:has(> div > #left-sidebar) { background-color: var(--g-bg) !important; box-shadow: var(--g-shadow) !important;
  backdrop-filter: blur(30px) saturate(1.6) !important; -webkit-backdrop-filter: blur(30px) saturate(1.6) !important; color: var(--g-fg) !important; }
*:has(> #left-sidebar), #left-sidebar { background-color: transparent !important; }


/* surf-fix-29b: chat strip + title chip = same glass as the panel; note fades out before the chat box */
.note-chat-input.bottom { background: transparent !important; border-top: 0 !important;
  backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }
.sidebar-right .editor-wrapper {
  -webkit-mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - var(--surf-chat-h, 110px) - 70px), transparent calc(100% - var(--surf-chat-h, 110px) - 6px));
          mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - var(--surf-chat-h, 110px) - 70px), transparent calc(100% - var(--surf-chat-h, 110px) - 6px)); }
.chat-title { background: var(--g-bg) !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important;
  box-shadow: 0 0 0 1px var(--g-line) inset !important; }

/* surf-fix-29d: chat area fades into the theme tint (no mask) */
.sidebar-right .editor-wrapper { -webkit-mask-image: none !important; mask-image: none !important; }
.note-chat-input.bottom { background: transparent !important; }
/* surf-fix-29e: Surf's own overlay above the chat box becomes the fade (it had a hard-edged 1px backdrop blur) */
.note-chat-input.bottom::before { /* surf-fix-29f: progressive blur, same glass as the panel */
  background: var(--g-bg) !important;
  backdrop-filter: blur(22px) saturate(1.4) !important; -webkit-backdrop-filter: blur(22px) saturate(1.4) !important;
  -webkit-mask-image: linear-gradient(0deg, #000 0, #000 62%, rgba(0,0,0,.6) 80%, transparent 100%) !important;
          mask-image: linear-gradient(0deg, #000 0, #000 62%, rgba(0,0,0,.6) 80%, transparent 100%) !important; }
/* surf-fix-29e: glass top bar (normal + collapsible overlay) */
#app-contents > .vertical-window-bar, #app-contents > .horizontal-window-bar {
  isolation: isolate; background-color: transparent !important;
  backdrop-filter: none !important; -webkit-backdrop-filter: none !important; color: var(--g-fg) !important;
  box-shadow: 0 1px 0 var(--g-line) !important; }
#app-contents > .vertical-window-bar::before, #app-contents > .horizontal-window-bar::before {
  content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; /* surf-fix-29h */
  background-image: linear-gradient(var(--g-bg), var(--g-bg)), var(--background-image, none);
  background-size: 100% 100%, 100vw 100vh; background-position: 0 0, 0 0; background-repeat: no-repeat;
  filter: blur(30px) saturate(1.5); clip-path: inset(0); }
/* surf-fix-29: hidden/floating left sidebar over web pages: own blurred wallpaper copy (backdrop can't blur webviews) */
*:has(> div > #left-sidebar) { isolation: isolate; backdrop-filter: none !important; -webkit-backdrop-filter: none !important;
  background-color: transparent !important; }
*:has(> div > #left-sidebar)::before { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; /* surf-fix-29h */
  background-image: linear-gradient(var(--g-bg), var(--g-bg)), var(--background-image, none);
  background-size: 100% 100%, 100vw 100vh; background-position: 0 0, 0 0; background-repeat: no-repeat;
  filter: blur(30px) saturate(1.5); clip-path: inset(0); }
#left-sidebar, #left-sidebar button, #left-sidebar a, #left-sidebar span { color: var(--g-fg); }
/* surf-fix-44: note opened full screen (as a tab) = same glass as the side panel */
.browser-window > .wrapper:has(> .text-resource-wrapper) { background-color: var(--g-bg) !important; box-shadow: var(--g-shadow) !important;
  backdrop-filter: blur(28px) saturate(1.5) !important; -webkit-backdrop-filter: blur(28px) saturate(1.5) !important; color: var(--g-fg) !important; }
.text-resource-wrapper { color: var(--g-fg) !important; }
.text-resource-wrapper > .content > input { background-color: transparent !important; color: var(--g-fg) !important; }
.text-resource-wrapper [class*="border-"], .text-resource-wrapper table, .text-resource-wrapper th, .text-resource-wrapper td { border-color: var(--g-line) !important; }
`,
    glass: `
/* surf-fix-27: frosted glass tinted with the wallpaper colour; light/dark aware */
#app-contents { --g-h: var(--base-color-hue, 220); --g-s: calc(var(--base-color-saturation, 25) * 1%);
  --g-bg: hsl(var(--g-h) var(--g-s) 97% / .58); --g-bg2: hsl(var(--g-h) var(--g-s) 99% / .72);
  --g-solid: hsl(var(--g-h) var(--g-s) 95% / .97); --g-fg: #14141a; --g-fg2: #44444e; --g-line: rgba(0,0,0,.10); --g-shadow: 0 0 0 1px rgba(255,255,255,.35) inset;
  background: #8a8a90 var(--background-image, none) center / cover no-repeat !important; }
.dark #app-contents, #app-contents.dark { --g-bg: hsl(var(--g-h) var(--g-s) 9% / .58); --g-bg2: hsl(var(--g-h) var(--g-s) 14% / .78);
  --g-solid: hsl(var(--g-h) var(--g-s) 11% / .97); --g-fg: #f4f4f7; --g-fg2: #c3c3cb; --g-line: rgba(255,255,255,.14); --g-shadow: 0 0 0 1px rgba(255,255,255,.08) inset; }
.sidebar-right {
  background-color: var(--g-bg) !important; box-shadow: var(--g-shadow) !important;
  backdrop-filter: blur(30px) saturate(1.6) !important; -webkit-backdrop-filter: blur(30px) saturate(1.6) !important;
  color: var(--g-fg) !important; }
#left-sidebar, #sidebar-right, .text-resource-wrapper, #sidebar-right .bg-white, #sidebar-right .bg-gray-50,
#sidebar-right .bg-gray-100, #sidebar-right [class*="bg-gray-9"], #left-sidebar [class*="bg-white"] { background-color: transparent !important; color: inherit !important; }
#sidebar-right [class*="border-"] { border-color: var(--g-line) !important; }
.editor, .dark .editor { --background: transparent; --background-menu: var(--g-bg2); --background-menu-muted: var(--g-bg2);
  --color-text: var(--g-fg); --color-text-muted: var(--g-fg2); }
.editor h1, .editor h2, .editor h3, .editor h4, .editor h5, .editor h6,
.tiptap h1, .tiptap h2, .tiptap h3, .tiptap h4, .tiptap h5, .tiptap h6 { color: var(--g-fg) !important; }
.note-chat-input.bottom::before, .context-controls.bottom::before { background: none !important; }
.note-chat-input.bottom { background: var(--g-bg2) !important; backdrop-filter: blur(18px) !important; -webkit-backdrop-filter: blur(18px) !important;
  border-top: 1px solid var(--g-line); }
.chat-title { background: var(--g-bg2) !important; color: var(--g-fg) !important; border-radius: 8px;
  backdrop-filter: blur(12px) !important; -webkit-backdrop-filter: blur(12px) !important; }
#sidebar-right table, #sidebar-right th, #sidebar-right td { border-color: var(--g-line) !important; }

*:has(> div > #left-sidebar) { background-color: var(--g-bg) !important; box-shadow: var(--g-shadow) !important;
  backdrop-filter: blur(30px) saturate(1.6) !important; -webkit-backdrop-filter: blur(30px) saturate(1.6) !important; color: var(--g-fg) !important; }
*:has(> #left-sidebar), #left-sidebar { background-color: transparent !important; }


/* surf-fix-29b: chat strip + title chip = same glass as the panel; note fades out before the chat box */
.note-chat-input.bottom { background: transparent !important; border-top: 0 !important;
  backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }
.sidebar-right .editor-wrapper {
  -webkit-mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - var(--surf-chat-h, 110px) - 70px), transparent calc(100% - var(--surf-chat-h, 110px) - 6px));
          mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - var(--surf-chat-h, 110px) - 70px), transparent calc(100% - var(--surf-chat-h, 110px) - 6px)); }
.chat-title { background: var(--g-bg) !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important;
  box-shadow: 0 0 0 1px var(--g-line) inset !important; }

/* surf-fix-29d: chat area fades into the theme tint (no mask) */
.sidebar-right .editor-wrapper { -webkit-mask-image: none !important; mask-image: none !important; }
.note-chat-input.bottom { background: transparent !important; }
/* surf-fix-29e: Surf's own overlay above the chat box becomes the fade (it had a hard-edged 1px backdrop blur) */
.note-chat-input.bottom::before { /* surf-fix-29f: progressive blur, same glass as the panel */
  background: var(--g-bg) !important;
  backdrop-filter: blur(22px) saturate(1.4) !important; -webkit-backdrop-filter: blur(22px) saturate(1.4) !important;
  -webkit-mask-image: linear-gradient(0deg, #000 0, #000 62%, rgba(0,0,0,.6) 80%, transparent 100%) !important;
          mask-image: linear-gradient(0deg, #000 0, #000 62%, rgba(0,0,0,.6) 80%, transparent 100%) !important; }
/* surf-fix-29e: glass top bar (normal + collapsible overlay) */
#app-contents > .vertical-window-bar, #app-contents > .horizontal-window-bar {
  isolation: isolate; background-color: transparent !important;
  backdrop-filter: none !important; -webkit-backdrop-filter: none !important; color: var(--g-fg) !important;
  box-shadow: 0 1px 0 var(--g-line) !important; }
#app-contents > .vertical-window-bar::before, #app-contents > .horizontal-window-bar::before {
  content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; /* surf-fix-29h */
  background-image: linear-gradient(var(--g-bg), var(--g-bg)), var(--background-image, none);
  background-size: 100% 100%, 100vw 100vh; background-position: 0 0, 0 0; background-repeat: no-repeat;
  filter: blur(30px) saturate(1.5); clip-path: inset(0); }
/* surf-fix-29: hidden/floating left sidebar over web pages: own blurred wallpaper copy (backdrop can't blur webviews) */
*:has(> div > #left-sidebar) { isolation: isolate; backdrop-filter: none !important; -webkit-backdrop-filter: none !important;
  background-color: transparent !important; }
*:has(> div > #left-sidebar)::before { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; /* surf-fix-29h */
  background-image: linear-gradient(var(--g-bg), var(--g-bg)), var(--background-image, none);
  background-size: 100% 100%, 100vw 100vh; background-position: 0 0, 0 0; background-repeat: no-repeat;
  filter: blur(30px) saturate(1.5); clip-path: inset(0); }
#left-sidebar, #left-sidebar button, #left-sidebar a, #left-sidebar span { color: var(--g-fg); }
/* surf-fix-28 */
/* surf-fix-44: note opened full screen (as a tab) = same glass as the side panel */
/* surf-fix-44b: lighter tint than the side panel; a full-window veil at panel strength hid the wallpaper */
#app-contents { --g-bg-full: hsl(var(--g-h) var(--g-s) 97% / .30); }
.dark #app-contents, #app-contents.dark { --g-bg-full: hsl(var(--g-h) var(--g-s) 9% / .50); }
#app-contents .browser-window > .wrapper:has(> .text-resource-wrapper) { background-color: var(--g-bg-full) !important; box-shadow: var(--g-shadow) !important;
  backdrop-filter: blur(22px) saturate(1.5) !important; -webkit-backdrop-filter: blur(22px) saturate(1.5) !important; color: var(--g-fg) !important; }
.text-resource-wrapper { color: var(--g-fg) !important; }
.text-resource-wrapper > .content > input { background-color: transparent !important; color: var(--g-fg) !important; }
.text-resource-wrapper [class*="border-"], .text-resource-wrapper table, .text-resource-wrapper th, .text-resource-wrapper td { border-color: var(--g-line) !important; }
`,
    custom: "",
  };

  // ---------------------------------------------------------------- collapsible top bar
  const TOPBAR_CSS = `
html.surf-topbar-collapsible #app-contents > .vertical-window-bar,
html.surf-topbar-collapsible #app-contents > .horizontal-window-bar {
  position: absolute !important; top: 0; left: 0; right: 0; z-index: 2147483000;
  transform: translateY(-100%); opacity: 0; transition: transform .16s ease, opacity .16s ease;
  background: rgba(255,255,255,.78); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
  box-shadow: 0 1px 0 rgba(0,0,0,.06), 0 6px 18px rgba(0,0,0,.08);
}
.dark html.surf-topbar-collapsible #app-contents > .vertical-window-bar,
html.surf-topbar-collapsible .dark #app-contents > .vertical-window-bar,
html.surf-topbar-collapsible.dark #app-contents > .vertical-window-bar,
html.surf-topbar-collapsible body.dark #app-contents > .vertical-window-bar,
html.surf-topbar-collapsible body.dark #app-contents > .horizontal-window-bar { background: rgba(18,18,18,.82); }
html.surf-topbar-collapsible.surf-topbar-revealed #app-contents > .vertical-window-bar,
html.surf-topbar-collapsible.surf-topbar-revealed #app-contents > .horizontal-window-bar { transform: none; opacity: 1; }
#surf-topbar-hotzone { position: fixed; top: 0; left: 0; right: 0; height: 6px; z-index: 2147483001; display: none; -webkit-app-region: no-drag; } /* surf-fix-27 */
html.surf-topbar-collapsible #left-sidebar > .horizontal-window-bar { height: calc(100% - 2px) !important; }
html.surf-topbar-collapsible #surf-topbar-hotzone { display: block; }
`;

  // surf-fix-41: glass presets on the Settings window, over Surf's desktop background (blurred copy from the main process)
  const SETTINGS_GLASS_COMMON = `
html::before { content: ""; position: fixed; inset: -60px; z-index: -1; pointer-events: none;
  background: linear-gradient(var(--sg-tint), var(--sg-tint)), var(--surf-desktop-bg, none) center / cover no-repeat, var(--sg-fallback);
  filter: blur(32px) saturate(1.4); }
html, body, #app, main, .content-wrapper { background: transparent !important; background-color: transparent !important; }
.tabs { background: var(--sg-bar) !important; border-bottom: 1px solid var(--sg-line) !important;
  backdrop-filter: blur(24px) saturate(1.5); -webkit-backdrop-filter: blur(24px) saturate(1.5); }
.tab.active { background: var(--sg-card2) !important; }
.tab:hover { background: var(--sg-card) !important; }
.setting, .dev-wrapper, .search-wrapper, .default-wrapper, .extension-item, .wrapper.svelte-1m31ktf, .box, .license-output {
  background: var(--sg-card) !important; border: 1px solid var(--sg-line) !important; box-shadow: var(--sg-shadow) !important;
  backdrop-filter: blur(18px) saturate(1.4); -webkit-backdrop-filter: blur(18px) saturate(1.4); }
select, input, textarea, .surf-select { background: var(--sg-card2) !important; border-color: var(--sg-line) !important; color: var(--color-text) !important; }
select option { background: var(--sg-solid); color: var(--color-text); }
.radio-item label { background: var(--sg-card2) !important; }
.radio-item span { color: var(--color-text) !important; }
`;
  const SETTINGS_GLASS_CSS = {
    glass: `
:root { --color-text: #14141a; --color-text-muted: #3c3c46; --color-background: transparent; --color-background-light: rgba(255,255,255,.42);
  --color-background-dark: rgba(255,255,255,.30); --color-border: rgba(0,0,0,.09); --color-border-dark: rgba(0,0,0,.16);
  --sg-bar: rgba(255,255,255,.38); --sg-card: rgba(255,255,255,.34); --sg-card2: rgba(255,255,255,.52); --sg-solid: #f4f4f7;
  --sg-line: rgba(255,255,255,.45); --sg-shadow: 0 1px 0 rgba(255,255,255,.5) inset, 0 6px 24px rgba(0,0,0,.06);
  --sg-tint: rgba(255,255,255,.22); --sg-fallback: #9a9aa2; }
@media (prefers-color-scheme: dark) { :root { --color-text: #f4f4f7; --color-text-muted: #c3c3cb; --color-background-light: rgba(40,40,48,.45);
  --color-background-dark: rgba(30,30,36,.40); --color-border: rgba(255,255,255,.12); --color-border-dark: rgba(255,255,255,.2);
  --color-link: #9ec1ff; --color-link-dark: #c4d8ff;
  --sg-bar: rgba(28,28,34,.42); --sg-card: rgba(36,36,44,.40); --sg-card2: rgba(50,50,60,.50); --sg-solid: #23232a;
  --sg-line: rgba(255,255,255,.12); --sg-shadow: 0 1px 0 rgba(255,255,255,.06) inset, 0 6px 24px rgba(0,0,0,.18);
  --sg-tint: rgba(10,10,14,.38); --sg-fallback: #26262c; } }
` + SETTINGS_GLASS_COMMON,
    glass1: `
:root { --color-text: #f4f4f6; --color-text-muted: #c6c6cc; --color-background: transparent; --color-background-light: rgba(30,30,38,.50);
  --color-background-dark: rgba(20,20,26,.40); --color-border: rgba(255,255,255,.14); --color-border-dark: rgba(255,255,255,.22);
  --color-link: #9ec1ff; --color-link-dark: #c4d8ff;
  --sg-bar: rgba(16,16,20,.48); --sg-card: rgba(20,20,26,.42); --sg-card2: rgba(34,34,42,.55); --sg-solid: #1c1c22;
  --sg-line: rgba(255,255,255,.12); --sg-shadow: 0 1px 0 rgba(255,255,255,.06) inset, 0 6px 24px rgba(0,0,0,.25);
  --sg-tint: rgba(8,8,12,.48); --sg-fallback: #16161b; }
` + SETTINGS_GLASS_COMMON,
  };

  let state = { youtube_norecs: false, youtube_clean: true, collapsible_topbar: false, theme_preset: "default", custom_css: "" };

  function styleEl(id) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement("style");
      el.id = id;
      (document.head || document.documentElement).appendChild(el);
    }
    return el;
  }

  // keep our <style> tags last so they win over stylesheets Vite injects later
  const OURS = ["surf-fixes-settings", "surf-fixes-base", "surf-custom-css"];
  function keepLast() {
    const head = document.head;
    if (!head) return;
    const ours = OURS.map((id) => document.getElementById(id)).filter((el) => el && el.parentNode === head);
    // only move when a foreign node sits after one of ours (moving is itself a head mutation)
    const tail = Array.from(head.children).slice(-ours.length);
    if (ours.every((el, i) => tail[i] === el)) return;
    for (const el of ours) head.appendChild(el);
  }

  function applyCss() {
    const preset = PRESET_CSS[state.theme_preset] != null ? state.theme_preset : "default";
    const put = (id, css) => { const el = styleEl(id); if (el.textContent !== css) el.textContent = css; };
    put("surf-fixes-base", isMain ? TOPBAR_CSS : "");
    const extra = preset === "custom" ? "\n" + (state.custom_css || "") : "";
    // surf-fix-41: the Settings window gets its own glass sheet (the main-window presets target #app-contents)
    put("surf-custom-css", isSettings ? (SETTINGS_GLASS_CSS[preset] || "") + extra : PRESET_CSS[preset] + extra);
    keepLast();
  }

  // ---------------------------------------------------------------- top bar behaviour (main window)
  let hideTimer = null;
  function bar() { return document.querySelector("#app-contents > .vertical-window-bar, #app-contents > .horizontal-window-bar"); }
  function reveal(on) {
    clearTimeout(hideTimer);
    if (on) document.documentElement.classList.add("surf-topbar-revealed");
    else hideTimer = setTimeout(() => {
      const b = bar();
      if (b && (b.matches(":hover") || b.contains(document.activeElement))) return;
      document.documentElement.classList.remove("surf-topbar-revealed");
    }, 350);
  }

  // surf-fix-34: overlay top bar can't use -webkit-app-region (the page's no-drag box underneath wins) -> do it by hand
  function wireBarDrag(b) {
    if (!b || b.__surf34) return;
    b.__surf34 = true;
    const empty = (el) => !el.closest('button, a, input, textarea, select, [role="button"], [role="tab"], [contenteditable], .no-drag, [draggable="true"]');
    b.addEventListener("dblclick", (e) => {
      if (!document.documentElement.classList.contains("surf-topbar-collapsible") || !empty(e.target)) return;
      ipcRenderer.send("surf-fixes:win:toggle-max");
    });
    b.addEventListener("mousedown", (e) => {
      if (e.button !== 0 || e.detail > 1 || !document.documentElement.classList.contains("surf-topbar-collapsible") || !empty(e.target)) return;
      ipcRenderer.send("surf-fixes:win:drag-start", { ratio: e.clientX / Math.max(1, innerWidth) });
      const up = () => { ipcRenderer.send("surf-fixes:win:drag-end"); window.removeEventListener("mouseup", up, true); };
      window.addEventListener("mouseup", up, true);
    });
  }
  function setupTopbar() {
    if (!isMain) return;
    document.documentElement.classList.toggle("surf-topbar-collapsible", !!state.collapsible_topbar);
    try { wireBarDrag(bar()); } catch (e) {}
    if (!state.collapsible_topbar) document.documentElement.classList.remove("surf-topbar-revealed");
    if (document.getElementById("surf-topbar-hotzone") || !document.body) return;
    const hz = document.createElement("div");
    hz.id = "surf-topbar-hotzone";
    hz.addEventListener("mouseenter", () => reveal(true));
    document.body.appendChild(hz);
    document.addEventListener("mouseover", (e) => {
      if (!document.documentElement.classList.contains("surf-topbar-collapsible")) return;
      const b = bar();
      if (!b) return;
      if (b.contains(e.target)) reveal(true);
      else if (document.documentElement.classList.contains("surf-topbar-revealed")) reveal(false);
    }, true);
    document.addEventListener("mouseleave", () => reveal(false));
    document.addEventListener("mousemove", (e) => {
      if (e.clientY <= 4 && document.documentElement.classList.contains("surf-topbar-collapsible")) reveal(true);
    }, true);
  }

  // ---------------------------------------------------------------- settings window injection
  const SETTINGS_CSS = `
#surf-fixes-appearance > .setting { margin-top: 16px; }
.surf-select { font: inherit; font-size: 14px; padding: 6px 30px 6px 12px; border-radius: 10px; border: 0;
  background: rgba(0,0,0,.07); color: inherit; cursor: pointer; }
.surf-css-editor { display: flex; flex-direction: column; gap: 8px; margin-top: 14px; }
.surf-css-editor[hidden] { display: none; }
.surf-css-editor textarea { width: 100%; min-height: 240px; box-sizing: border-box; resize: vertical; tab-size: 2;
  font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: 12.5px; line-height: 1.45;
  padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(0,0,0,.12); background: rgba(255,255,255,.75); color: inherit; }
.surf-css-editor .surf-row { display: flex; gap: 8px; justify-content: flex-end; align-items: center; }
.surf-css-editor .surf-status { margin-right: auto; font-size: 12px; opacity: .65; }
.surf-btn { font: inherit; font-size: 13px; padding: 6px 14px; border-radius: 10px; border: 0; cursor: pointer;
  background: rgba(0,0,0,.08); color: inherit; }
.surf-btn.primary { background: #ff4eed; color: #fff; }
.surf-help { font-size: 12px; line-height: 1.5; opacity: .75; }
.surf-help code { font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; background: rgba(0,0,0,.06);
  padding: 0 4px; border-radius: 4px; }
.dark .surf-select, .dark .surf-btn { background: rgba(255,255,255,.1); }
.dark .surf-css-editor textarea { background: rgba(0,0,0,.35); border-color: rgba(255,255,255,.15); }
.surf-ai-hint { margin-top: 14px; font-size: 13px; line-height: 1.5; opacity: .8; }
.surf-ai-hint code { font-family: ui-monospace, Consolas, monospace; font-size: 12px; background: rgba(0,0,0,.06);
  padding: 0 4px; border-radius: 4px; user-select: all; }
`;

  const HELP_HTML = `Se aplica a la ventana principal (barras laterales, escritorio, notas) y a esta ventana.
Variables útiles del editor de notas: <code>.editor { --background; --color-text; --color-text-muted;
--color-link; --color-brand; --background-menu }</code>. Selectores útiles: <code>#app-contents</code> (fondo general,
admite <code>--background-image</code>), <code>#left-sidebar</code>, <code>.vertical-window-bar</code> (barra superior),
<code>.tiptap</code> (texto de las notas), <code>body.dark</code> (modo oscuro). <kbd>Ctrl</kbd>+<kbd>Enter</kbd> aplica.`;

  const ICON_TOPBAR = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16"/><path d="M10 6.5h4"/></svg>';
  const ICON_THEME = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21a9 9 0 0 1 0 -18c4.97 0 9 3.582 9 8c0 1.06 -.474 2.078 -1.318 2.828c-.844 .75 -1.989 1.172 -3.182 1.172h-2.5a2 2 0 0 0 -1 3.75a1.3 1.3 0 0 1 -1 2.25"/><path d="M8.5 10.5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M12.5 7.5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M16.5 10.5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/></svg>';

  // surf-fix-42: memory saver. Background tabs unused for N minutes are offloaded with Surf's own
  // tabsManager.deactivateTab (its webview and renderer process go away; the tab reloads when you open it
  // again). Never the tab you are looking at, never a tab playing audio. Runs in the main world, where Surf's
  // services live; this isolated preload only passes the setting.
  const TAB_SAVER_MAIN = function () {
    if (window.__surfTabSaver) return;
    const last = new Map();
    let limit = 0;
    window.__surfTabSaverSet = (minutes) => { limit = minutes > 0 ? minutes * 60000 : 0; };
    const tick = () => {
      try {
        const tm = window.__oasisService && window.__oasisService.tabsManager;
        if (!tm) return;
        const now = Date.now(), active = tm.activeTabIdValue;
        if (active) last.set(active, now);
        const live = Array.from(tm.activatedTabsValue || []);
        for (const id of Array.from(last.keys())) if (id !== active && !live.includes(id)) last.delete(id);
        if (!limit) return;
        for (const id of live) {
          if (id === active) continue;
          if (!last.has(id)) { last.set(id, now); continue; }
          let audible = false;
          try { const w = document.getElementById("webview-webview-" + id); audible = !!(w && w.isCurrentlyAudible && w.isCurrentlyAudible()); } catch (e) {}
          if (audible) { last.set(id, now); continue; }
          if (now - last.get(id) >= limit) {
            last.delete(id);
            try { tm.deactivateTab(id); } catch (e) {}
          }
        }
      } catch (e) {}
    };
    window.__surfTabSaver = setInterval(tick, 10000);
  };
  function setupTabSaver() {
    if (!isMain) return;
    const m = Number(state.tab_saver_minutes);
    const minutes = Number.isFinite(m) ? m : 1;
    webFrame.executeJavaScript("(" + TAB_SAVER_MAIN.toString() + ")(); window.__surfTabSaverSet(" + minutes + ");").catch(() => {});
  }

  function set(patch) { return ipcRenderer.invoke("surf-fixes:ui:set", patch).then((s) => { state = s; applyCss(); setupTopbar(); return s; }); }

  function fromTemplate(tpl, title, desc, icon) {
    const el = tpl.cloneNode(true);
    el.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    const h2 = el.querySelector("h2");
    if (h2) h2.textContent = title;
    const p = el.querySelector(".info p, p");
    if (p) p.textContent = desc;
    const oldIcon = el.querySelector(".title svg");
    if (oldIcon && icon) { const t = document.createElement("template"); t.innerHTML = icon; oldIcon.replaceWith(t.content.firstChild); }
    return el;
  }

  function injectAppearance(article) {
    const tpl = article.querySelector(".setting");
    if (!tpl || article.querySelector("#surf-fixes-appearance")) return;
    const host = document.createElement("div");
    host.id = "surf-fixes-appearance";
    host.style.cssText = "display:contents";

    // 1) collapsible top bar
    const tb = fromTemplate(tpl, "Barra superior colapsable",
      "Oculta la barra superior (menú, navegación y controles de ventana) para ganar espacio. Aparece al acercar el ratón al borde superior.",
      ICON_TOPBAR);
    const sw = tb.querySelector('button[role="switch"]');
    if (sw) {
      sw.setAttribute("aria-checked", String(!!state.collapsible_topbar));
      sw.removeAttribute("aria-labelledby");
      sw.setAttribute("aria-label", "Barra superior colapsable");
      sw.addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        const next = sw.getAttribute("aria-checked") !== "true";
        sw.setAttribute("aria-checked", String(next));
        set({ collapsible_topbar: next });
      });
    }

    // 1b) built-in YouTube cleaner (surf-fix-29)
    const yt = fromTemplate(tpl, "Sin Shorts ni jugables en YouTube",
      "Oculta los Shorts y los jugables (Playables) del inicio, búsquedas, barra lateral y pestañas de YouTube. Los enlaces a Shorts se abren como vídeo normal.",
      ICON_TOPBAR);
    const ysw = yt.querySelector('button[role="switch"]');
    if (ysw) {
      ysw.setAttribute("aria-checked", String(state.youtube_clean !== false));
      ysw.removeAttribute("aria-labelledby");
      ysw.setAttribute("aria-label", "Sin Shorts ni jugables en YouTube");
      ysw.addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        const next = ysw.getAttribute("aria-checked") !== "true";
        ysw.setAttribute("aria-checked", String(next));
        set({ youtube_clean: next });
      });
    }

    // 1c) YouTube without recommendations (surf-fix-29c)
    const yr = fromTemplate(tpl, "Sin recomendaciones en YouTube",
      "Oculta el feed de recomendaciones del inicio, los vídeos relacionados al ver un vídeo y las sugerencias de la pantalla final. Suscripciones, búsquedas y canales siguen igual.",
      ICON_TOPBAR);
    const yrs = yr.querySelector('button[role="switch"]');
    if (yrs) {
      yrs.setAttribute("aria-checked", String(state.youtube_norecs === true));
      yrs.removeAttribute("aria-labelledby");
      yrs.setAttribute("aria-label", "Sin recomendaciones en YouTube");
      yrs.addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        const next = yrs.getAttribute("aria-checked") !== "true";
        yrs.setAttribute("aria-checked", String(next));
        set({ youtube_norecs: next });
      });
    }

    // 2) theme preset + custom CSS
    const th = fromTemplate(tpl, "Tema",
      "Ajustes de color para la interfaz y el editor de notas. «Personalizado» te deja escribir tu propio CSS.",
      ICON_THEME);
    const swWrap = th.querySelector(".s--slider") || th.querySelector('button[role="switch"]');
    const select = document.createElement("select");
    select.className = "surf-select";
    for (const [v, label] of [["default", "Predeterminado"], ["oled", "Oscuro OLED"], ["contrast", "Alto contraste"], ["glass1", "Cristal 1 (oscuro)"], ["glass", "Cristal 2 (tintado)"], ["custom", "Personalizado"]]) {
      const o = document.createElement("option"); o.value = v; o.textContent = label; select.appendChild(o);
    }
    select.value = PRESET_CSS[state.theme_preset] != null ? state.theme_preset : "default";
    if (swWrap) swWrap.replaceWith(select); else th.querySelector("section")?.appendChild(select);

    const editor = document.createElement("div");
    editor.className = "surf-css-editor";
    editor.hidden = select.value !== "custom";
    editor.innerHTML = `<textarea spellcheck="false" placeholder="/* Escribe aquí tu CSS. Ejemplo: */\n.editor { --background: #101014; --color-text: #e6e6e6; }\n#app-contents { --background-image: none !important; background: #1b1b1f !important; }"></textarea>
<div class="surf-row"><span class="surf-status"></span><button type="button" class="surf-btn" data-act="reset">Restablecer</button><button type="button" class="surf-btn primary" data-act="apply">Aplicar</button></div>
<div class="surf-help">${HELP_HTML}</div>`;
    const ta = editor.querySelector("textarea");
    const status = editor.querySelector(".surf-status");
    ta.value = state.custom_css || "";
    const flash = (t) => { status.textContent = t; setTimeout(() => { if (status.textContent === t) status.textContent = ""; }, 2500); };
    const apply = () => set({ theme_preset: "custom", custom_css: ta.value }).then(() => flash("CSS aplicado"));
    editor.querySelector('[data-act="apply"]').addEventListener("click", apply);
    editor.querySelector('[data-act="reset"]').addEventListener("click", () => { ta.value = ""; set({ custom_css: "" }).then(() => flash("CSS restablecido")); });
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); apply(); }
      else if (e.key === "Tab") { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText("  ", s, ta.selectionEnd, "end"); }
    });
    select.addEventListener("change", () => { editor.hidden = select.value !== "custom"; set({ theme_preset: select.value }); });
    (th.querySelector(".setting > section, section") || th).after(editor);

    host.append(tb, yt, yr, th); // surf-fix-29 yt cards
    tpl.after(host);
  }

  // surf-fix-42 memory saver, shown in Settings → Avanzado right after the lazy tab context toggle
  const LAZY_TITLES = ["Preparar el contexto de la pestaña solo al preguntar", "Prepare tab context only when asking"]; // ES + EN (surf-i18n BACK)
  function injectAdvanced(article) {
    if (article.querySelector("#surf-fixes-advanced")) return;
    const h2 = Array.from(article.querySelectorAll("h2")).find((h) => LAZY_TITLES.includes(h.textContent.trim()));
    const tpl = h2 && (h2.closest(".setting") || h2.closest("section"));
    if (!tpl) return;
    const ms = fromTemplate(tpl, "Ahorro de memoria",
      "Descarga de la memoria las pestañas que no usas durante este tiempo; al volver a una, se recarga. Nunca la pestaña que estás viendo ni las que reproducen audio.",
      ICON_TOPBAR);
    const msWrap = ms.querySelector(".s--slider") || ms.querySelector('button[role="switch"]');
    const msSel = document.createElement("select");
    msSel.className = "surf-select";
    for (const [v, label] of [["0", "Nunca"], ["1", "1 minuto"], ["5", "5 minutos"], ["15", "15 minutos"], ["30", "30 minutos"], ["60", "1 hora"]]) {
      const o = document.createElement("option"); o.value = v; o.textContent = label; msSel.appendChild(o);
    }
    msSel.value = String(Number.isFinite(Number(state.tab_saver_minutes)) ? Number(state.tab_saver_minutes) : 1);
    if (msWrap) msWrap.replaceWith(msSel); else ms.querySelector("section")?.appendChild(msSel);
    msSel.addEventListener("change", () => set({ tab_saver_minutes: Number(msSel.value) }));
    ms.id = "surf-fixes-advanced";
    tpl.after(ms);
  }

  function injectAiHint(article) {
    if (article.querySelector(".surf-ai-hint")) return;
    const cards = article.querySelectorAll(":scope > div, :scope > section");
    const target = cards[cards.length - 1] || article;
    const p = document.createElement("p");
    p.className = "surf-ai-hint";
    p.innerHTML = `Modelos nuevos incluidos: Claude Opus 5.5, Fable 5.1, Sonnet 5.5 y Haiku 5.5; GPT-6 Astra, GPT-6.1 Sol, GPT-6 Luna, GPT-5.5 y GPT-5.4 nano (el más barato).
Basta con poner la API key del proveedor una vez: se usa para todos sus modelos.<br>
Para un modelo que salga en el futuro, añade un modelo personalizado (+) con el nombre exacto del modelo y este endpoint:
<code>http://127.0.0.1:47654/anthropic/v1/chat/completions</code> (Claude) o <code>http://127.0.0.1:47654/openai/v1/chat/completions</code> (OpenAI).`;
    target.appendChild(p);
  }

  function scanSettings() {
    for (const article of document.querySelectorAll("main article")) {
      if (article.querySelector('input[name="radio-group-app_style"]')) injectAppearance(article);
      injectAdvanced(article);
    }
    const tabs = document.querySelectorAll('[role="tab"]');
    if (tabs[1] && tabs[1].classList.contains("active")) {
      const article = document.querySelector("main article");
      if (article) injectAiHint(article);
    }
  }

  // ---------------------------------------------------------------- boot
  ipcRenderer.on("surf-fixes:ui:changed", (_e, s) => { state = s; applyCss(); setupTopbar(); setupTabSaver(); });

  // surf-fix-29c: expose the notes chat box height so the glass fade sits right above it
  let chatRO = null, chatEl = null;
  function watchChat() {
    const el = document.querySelector(".note-chat-input.bottom");
    if (el === chatEl) return;
    chatEl = el;
    if (chatRO) chatRO.disconnect();
    if (!el) return;
    const upd = () => {
      const sr = el.closest(".sidebar-right");
      const h = sr ? Math.max(0, sr.getBoundingClientRect().bottom - el.getBoundingClientRect().top) : el.offsetHeight;
      document.documentElement.style.setProperty("--surf-chat-h", Math.round(h) + "px");
    };
    chatRO = new ResizeObserver(upd);
    chatRO.observe(el);
    upd();
  }

  function boot() {
    applyCss();
    setupTopbar();
    if (isSettings) styleEl("surf-fixes-settings").textContent = SETTINGS_CSS;
    // surf-fix-41: Settings shows Surf's desktop background behind its glass; the main window reports which one it is
    if (isSettings) ipcRenderer.invoke("surf-fixes:ui:desktop-bg-get").then((u) => {
      if (u) document.documentElement.style.setProperty("--surf-desktop-bg", "url(\"" + u + "\")");
    }).catch(() => {});
    if (isMain) setupTabSaver(); // surf-fix-42
    if (isMain) {
      let lastBg = "";
      const reportBg = () => {
        try {
          const el = document.getElementById("app-contents") || document.querySelector(".relative-wrapper") || document.documentElement;
          const v = getComputedStyle(el).getPropertyValue("--background-image").trim();
          if (v && v !== lastBg) { lastBg = v; ipcRenderer.send("surf-fixes:ui:desktop-bg", v); }
        } catch (e) {}
      };
      setTimeout(reportBg, 3000);
      setInterval(reportBg, 15000);
    }
    const mo = new MutationObserver((muts) => {
      if (muts.some((m) => m.target === document.head)) keepLast();
      if (isSettings) scanSettings();
      if (isMain && !document.getElementById("surf-topbar-hotzone")) setupTopbar();
      if (isMain) { try { wireBarDrag(bar()); } catch (e) {} } // surf-fix-34b
      if (isMain) watchChat();
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
    if (isSettings) scanSettings();
  }

  ipcRenderer.invoke("surf-fixes:ui:get").then((s) => { if (s) state = s; }).catch(() => {}).finally(() => {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
    else boot();
  });
})();
