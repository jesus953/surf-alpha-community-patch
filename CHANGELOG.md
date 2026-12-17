# Changelog / Cambios

All versions are Windows builds of Surf 0.5.18 (Electron 37.2.6).
Todas las versiones son compilaciones para Windows de Surf 0.5.18 (Electron 37.2.6).

## v2.3 — 2026-12 (first public release / primera versión pública)

**English**
- Fixed: Surf could close completely a few seconds after an ad on some YouTube videos. The built-in ad blocker
  answered some rules with a redirect that crashes Electron 37 when the page has already dropped the request; those
  requests are now blocked instead (the ad is still blocked). Old behaviour: `"adblock_redirects": true` in
  `surf-fixes.json`.
- New (experimental, on by default): Google sign-in. On `accounts.google.com` only, Surf presents itself as Firefox (Google refuses
  embedded browsers) and goes back to the normal Chrome identity when the tab leaves. Off with
  `"google_login_ua": false` in `surf-fixes.json`.
- Changed: glass themes — full-screen notes use a lighter tint so the wallpaper shows through.
- Changed: the interface language follows the system language (Spanish if it starts with "es", English
  otherwise) until you pick one in Settings → General. Before, it always started in Spanish.
- Changed: English texts added for the memory saver, the YouTube options, "Export to…" and its messages.
- Removed: the "Nothing" theme. Profiles that used it go back to Default.
- Changed: the engine log level in `main.log` is `info` instead of `debug` (also for profiles that still had the
  old default saved).
- Installer rebuilt: Spanish or English depending on the Windows language. It uses Deta's original installer
  script, so it registers Surf as a possible default browser and installs the Visual C++ runtime if missing.

**Español**
- Arreglado: Surf podía cerrarse entero unos segundos después de un anuncio en algunos vídeos de YouTube. El
  bloqueador integrado respondía a algunas reglas con una redirección que tumba Electron 37 cuando la página ya ha
  soltado la petición; ahora esas peticiones se bloquean (el anuncio sigue bloqueado). Comportamiento antiguo:
  `"adblock_redirects": true` en `surf-fixes.json`.
- Nuevo (experimental, activado por defecto): inicio de sesión de Google. Solo en `accounts.google.com`, Surf se presenta como Firefox
  (Google rechaza los navegadores integrados) y vuelve a la identidad normal de Chrome al salir. Se desactiva con
  `"google_login_ua": false` en `surf-fixes.json`.
- Cambiado: temas de cristal — las notas a pantalla completa llevan un tinte más ligero para que se vea el fondo.
- Cambiado: el idioma de la interfaz sigue al del sistema (español si empieza por «es», inglés en los demás
  casos) hasta que eliges uno en Ajustes → General. Antes empezaba siempre en español.
- Cambiado: textos en inglés para el ahorro de memoria, las opciones de YouTube, «Exportar a…» y sus avisos.
- Quitado: el tema «Nothing». Los perfiles que lo usaban vuelven al predeterminado.
- Cambiado: el registro del motor en `main.log` pasa de `debug` a `info` (también en los perfiles que tenían
  guardado el valor antiguo).
- Instalador regenerado: en español o inglés según el idioma de Windows. Usa el script del instalador original de
  Deta, así que registra Surf como posible navegador predeterminado e instala el runtime de Visual C++ si falta.

## v2.2 — 2026-10-15

- New / Nuevo: **Export to… / Exportar a…** (PDF, Markdown, HTML) in the note menu / en el menú de la nota.
- New / Nuevo: GPT-5.4 nano in the model list / en la lista de modelos.
- Fixed / Arreglado: GPT-5 and later models failed ("Unsupported parameter: max_tokens") / fallaban.
- Fixed / Arreglado: glass themes on full-screen notes / temas de cristal en notas a pantalla completa.
- Changed / Cambiado: Memory saver moved to Settings → Advanced / «Ahorro de memoria» pasa a Ajustes → Avanzado.

## v2.1 — 2026-10-10

- New / Nuevo: memory saver (unloads unused tabs) / ahorro de memoria (descarga pestañas sin uso).
- Fixed / Arreglado: restarting one Surf's engine no longer kills other Surf instances on the same PC / reiniciar
  el motor de un Surf ya no cierra el de otros Surf del mismo PC.

## v2 — 2026-10-10

First distributable installer / primer instalador repartible:
- Startup, engine watchdog, single-instance fix, lighter search model, 2 ONNX threads, batches of 16, low priority /
  arranque, vigilante del motor, segunda instancia, modelo ligero, 2 hilos de ONNX, tandas de 16, prioridad baja.
- Onboarding without Deta's servers / bienvenida sin servidores de Deta.
- AI bridge for current OpenAI and Anthropic models with your own key; `? question` AI search; "Browse for me" /
  puente de IA con clave propia; búsqueda `? pregunta`; «Navegar por mí».
- Extensions: permissions, pop-ups, options pages, SponsorBlock / extensiones.
- PDF viewer for local files, clean Chrome UA, YouTube transcripts, ad-blocker fixes, external app links /
  visor de PDF locales, UA de Chrome, transcripciones de YouTube, arreglos del bloqueador, enlaces a otras apps.
- Spanish/English UI, themes (incl. glass), custom CSS, collapsible top bar, YouTube cleaner /
  interfaz ES/EN, temas (incl. cristal), CSS propio, barra plegable, limpiador de YouTube.
- Lazy tab context, note save debounce, database compaction / contexto perezoso, guardado de notas, compactación.
- Telemetry and auto-updater off / telemetría y actualizador desactivados.
