# Surf Alpha · community patch

**English** · [Español](README.es.md)

An unofficial, patched build of the **Surf 0.5.18 alpha** browser by [Deta](https://deta.surf) for Windows, kept working after Deta shut down the servers the alpha depended on. It installs over the original alpha (same application id) or from scratch, and it ships no one's personal data: everybody starts with a fresh Surf.

> **Unofficial.** This project is not affiliated with, endorsed by, or supported by Deta GmbH. "Surf", the Surf logo and the Deta name and logos belong to Deta. The alpha is closed-source Deta software, redistributed here with the permission of its author. See [NOTICE](NOTICE).
>
> The open-source Surf at [github.com/deta/surf](https://github.com/deta/surf) (1.x, Apache-2.0) is a different, later product. This repository is about the **0.5.18 alpha** only.

- **Download:** `Surf-0.5.18-patched-v2.3-setup.exe` from the [Releases](../../releases) page (about 250 MB). Check it against `SHA256SUMS.txt` (see [Verify the download](#verify-the-download)).
- **System:** Windows 10 / 11, 64-bit.
- **Language:** Spanish and English interface. It follows your Windows language (Spanish if Windows is in Spanish, English otherwise); you can switch it any time in *Settings → General → Language*.

---

## What it improves over the original alpha

### Startup and stability
- **About 2× faster startup** in our tests (window in ~1.8 s instead of ~5 s): the alpha waited several seconds for a dead Deta server on every launch; that check is now answered locally.
- **Opening a link or file from another app no longer breaks Surf's engine** (a second instance used to kill it).
- **Engine watchdog:** if Surf's internal engine crashes, it is restarted.
- **Several Surf instances on one PC don't interfere:** restarting the engine only stops *this* profile's engine, not every Surf on the machine.
- **First run without Deta's servers:** the welcome screen no longer gets stuck waiting for a verification e-mail that never comes.
- **No more crashes on some YouTube videos** (v2.3): the built-in ad blocker could make the whole browser close right after an ad.

### CPU and memory
- **The indexing engine no longer floods the CPU:** it used one thread per CPU core for every page; now it uses 2 threads at low priority.
- **Much less memory with long texts:** the engine processed up to 256 chunks at once (over 3 GB with a long YouTube transcript); it now works in small batches (~600 MB in the same case).
- **Notes are not re-processed on every keystroke**; they are saved 2 s after the last change.
- **Internal database compaction** and cache clean-up at startup.
- **Smaller local search model** (English) instead of the multilingual one: about 900 MB less RAM in the engine.
- **Memory saver** (*Settings → Advanced*): tabs you haven't used for a while are unloaded and reload when you come back (default 1 minute; 5/15/30/60 minutes or off). Never the current tab nor tabs playing audio.
- **"Prepare tab context only when asking"** (*Settings → Advanced*, on by default): switching tabs or opening a note no longer makes the engine work; the tab is prepared only when you ask the AI something.

### AI with current models and your own key
- Surf's built-in AI ran on Deta's account, which no longer exists. Put **your own API key** in *Settings → AI*: **OpenAI** or **Anthropic (Claude)**. One key per provider covers all its models.
- Current models in the list (Claude Opus 5.5, Fable 5.1, Sonnet 5.5, Haiku 5.5; GPT-6 Astra, GPT-6.1 Sol, GPT-6 Luna, GPT-5.5, GPT-5.4 nano), plus any future model as a custom model through the local bridge (`http://127.0.0.1:47654/anthropic/v1/chat/completions` or `…/openai/v1/chat/completions`).
- GPT-5 and later models work (the alpha sent an old parameter OpenAI rejects; the bridge translates it).
- **Arc-style AI search:** type `? your question` in the address bar for a direct answer page, and a **"Browse for me ✨ (AI)"** search engine that uses your selected model.
- Without a key, everything else (browsing, tabs, notes, desktop) works as usual.

### Extensions
- **Extension permissions are kept** across restarts (e.g. Proton Pass).
- **Extension pop-ups** no longer open tiny (25×25 px) or close by themselves.
- **Extension options pages** open in their own window (they didn't open before).
- Extensions that crashed at start (e.g. SponsorBlock) work.

### Websites
- **PDFs opened from File Explorer** show in Surf's viewer instead of a blank page.
- **Plain Chrome user agent:** Proton Mail/Pass no longer get stuck in a login loop.
- **Google sign-in** (v2.3, experimental, on by default): Google sometimes blocks Electron-based browsers like Surf ("This browser or app may not be secure"). This patch fixes it by presenting Surf as Firefox on `accounts.google.com` only (Chrome again everywhere else). It can be turned off with `"google_login_ua": false` in `%APPDATA%\Surf\surf-fixes.json`.
- **YouTube:** transcripts work again (to summarise and ask about videos), and the ad blocker no longer breaks clicks on YouTube or ChatGPT.
- **Links to other apps** (e.g. opening TIDAL or Steam from a website) ask first and remember your answer.
- Rotated desktop photos keep their orientation; big images are downscaled so the profile doesn't bloat.

### Looks
- **Themes** in *Settings → Appearance*: Default, OLED dark, High contrast, **Glass 1 (dark)**, **Glass 2 (tinted with your wallpaper)**, and **your own CSS**.
  - With the glass themes, the Settings window and full-screen notes are glass too, with your Surf wallpaper blurred behind.
- **Collapsible top bar** (hides and shows when the mouse gets close).
- **YouTube cleaner:** hides Shorts and Playables (on by default) and, optionally, recommendations.

### Notes
- **Export notes:** the three-dot menu of a note (side panel or full screen) has **Export to…** → **PDF** (A4, notebook style, tables not split across pages), **Markdown** or a single-file **web page (HTML)**.

### Privacy
- **Telemetry off**; calls to Deta's dead servers are cut.
- **Auto-updater off** (it pointed to Deta's dead servers).
- Ad-block lists are cached and refreshed weekly.
- A diagnostic log is written to `%APPDATA%\Surf\logs\main.log` (stays on your PC; the engine logs at `info` level).

---

## Install

1. Download `Surf-0.5.18-patched-v2.3-setup.exe` and run it.
2. The installer is **not digitally signed**, so Windows SmartScreen may say *"Windows protected your PC"*. Click **More info → Run anyway**.
3. Choose the folder (default `C:\Program Files\Surf`) and accept the administrator prompt. Desktop and Start-menu shortcuts are created.

**Over the original alpha (or an older patched version):** close Surf first. The installer replaces the program because it uses the same application id. Your data in `%APPDATA%\Surf` (tabs, notes, settings, keys) is kept.

**From scratch:** on the first launch the welcome screen asks for an e-mail. Deta's verification servers no longer exist, so this build skips that step:
1. Type any e-mail (it is not sent anywhere), tick the box and press the verification button. It moves on by itself.
2. Fill in or skip the rest (profile, import, language, layout).
3. Press the final button. Surf restarts once and opens.

On the first launch Surf downloads its small local search model (~65 MB, from Hugging Face), so you need an internet connection that first time.

If the Visual C++ runtime is missing, the installer downloads it from Microsoft (`aka.ms/vs/17/release/vc_redist.x64.exe`), like Deta's original installer did.

## Verify the download

In PowerShell:

```powershell
Get-FileHash .\Surf-0.5.18-patched-v2.3-setup.exe -Algorithm SHA256
```

The result must match the line in `SHA256SUMS.txt` from the same release.

## Uninstall / go back to the original alpha

- **Uninstall:** Windows Settings → Apps → **Surf** → Uninstall. Your data in `%APPDATA%\Surf` is kept; delete that folder by hand if you want it gone too.
- **Back to the original alpha:** uninstall this build and install Deta's original 0.5.18 installer, if you still have it (it is not distributed here). Keep in mind:
  - The original alpha still depends on Deta's servers: a **new** profile can't get past the welcome screen, AI needs your own key set up differently, and startup is slower.
  - This build switched the local search model to the English one and moved the old search index aside (`sffs_backend\index.usearch.bak-…`); the original alpha will rebuild its index and download its multilingual model again.
  - The patch's own files in `%APPDATA%\Surf` (`surf-fixes.json`, `surf-fixes-ui.json`, `extension-permissions.json`, `external-protocols.json`, `surf-fixes-desktop-bg.*`, `logs\main.log`) can be deleted; the original ignores them.

## Network use

Besides the websites you visit, this build only connects to:
- the AI provider whose key you entered, only when you use AI;
- YouTube, for video transcripts; DuckDuckGo, for "Browse for me";
- Hugging Face, once, for the local search model; the ad-block list servers, weekly;
- Microsoft, only during installation and only if the Visual C++ runtime is missing.

It listens only on `127.0.0.1` (local bridges on ports 47654, 47655 and 47656, plus a random local port that answers the dead activation check).

## Known limitations

- It is an **alpha** of a product Deta abandoned: expect bugs.
- Anything that relied on Deta's servers (account, sync, included AI, updates) is gone.
- If you chat right after opening a YouTube video, the answer may miss the video; wait 3–5 s after opening it.
- The local search model is tuned for English (asking the AI in other languages works; only Surf's internal semantic search is affected).
- Windows only. The installer is unsigned (SmartScreen warning).

## What's in this repository

- [`patches/`](patches/) — the source of the patch's own code (MIT), as it ships inside `resources\app.asar` (`out/main/surf-fixes/*.js`, the loader, the translation table). Deta's own code is **not** included.
- [`docs/PATCHES.md`](docs/PATCHES.md) — what each patch does and which Deta files were edited (described, not copied).
- [`docs/BUILD.md`](docs/BUILD.md) and [`build/package.json`](build/package.json) — how the installer is built.
- [`CHANGELOG.md`](CHANGELOG.md), [`LICENSE`](LICENSE) (MIT, for this repository's files only), [`NOTICE`](NOTICE).

The installer itself is published only in **Releases**, never in the repository.

## Credits

- **Surf** and the 0.5.18 alpha: [Deta](https://deta.surf). Thanks to Surf's author for allowing the alpha to be shared.
- Built on Electron/Chromium and the open-source libraries bundled in the alpha (licences in `LICENSES.chromium.html` and inside `app.asar`).
- Patches: the Surf community.
