# Building the installer

The installer is not compiled from source (the alpha is closed source). It is repackaged from a patched Surf
installation with electron-builder's `--prepackaged` mode.

1. Start from a Surf 0.5.18 folder whose `resources\app.asar` (+ `app.asar.unpacked`) carries the patch, and
   delete `Uninstall Surf.exe` from that copy.
   To change a few files inside `app.asar` without repacking everything (so the unpacked set stays identical), use
   [`../build/asar-swap.js`](../build/asar-swap.js): `node asar-swap.js <in.asar> <out.asar> <folder> <path/inside/asar> ...`
   (files missing from the archive are added). Rebuilding the unmodified archive gives a byte-identical copy.
2. Next to it, use [`../build/package.json`](../build/package.json) and a `buildres/` folder with `icon.ico` and
   `installer.nsh` (both taken from Deta's alpha: `app.asar` → `build/resources/prod/icon.ico` and
   `build/installer.nsh`).
3. Build:
   ```
   npx electron-builder@24.13.3 --win nsis --x64 --prepackaged <folder> --publish never
   ```
   `appId` stays `ea.browser.deta.surf`, so the installer replaces an existing Surf alpha (same uninstall entry).
   Executable editing/signing is off: `Surf.exe` keeps Deta's original resources.
4. Verify: extract the installer with `7za x` (7-Zip; electron-builder ships one in `7zip-bin`) and compare the
   SHA-256 of every file with the source folder (91 files; only `resources\elevate.exe` comes from
   electron-builder).

## v2.3 reference hashes (SHA-256)

| File | SHA-256 |
|---|---|
| `resources\app.asar` | `7d4751f6b6be0b0c5f11f80a138f6c9ecb3650cdf29e45420697b843d4b3ac9e` |
| `resources\app.asar.unpacked\resources\bin\surf-backend.exe` | `7e9db12ef11e8525d93a82a3215b450949197e41b87964b8848177f9769879dc` |
| `resources\app.asar.unpacked\node_modules\@horizon\backend\index.node` | `5308f1ac0f36506139171d53ccec8767d654a333f79b9e35d7fac023d580d8d6` |

The installer's own hash is in `SHA256SUMS.txt` in each release.
