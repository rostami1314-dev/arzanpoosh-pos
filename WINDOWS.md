# Windows desktop foundation

This branch adds a Windows desktop shell for the existing Arzan Poosh POS.

## Current scope
- Packages the existing `index.html` POS in an Electron desktop window.
- Serves the local app from loopback HTTP on 127.0.0.1 so Chromium storage APIs and service workers have a stable local origin.
- Uses the desktop Chromium profile for local IndexedDB storage; Windows data is independent from Android data.
- Provides an NSIS x64 installer with Start Menu and desktop shortcuts.
- Does not alter Capacitor's Android native project or Android package identity.

## Build
- `npm install`
- `npm run windows:dev`
- `npm run windows:dist`

GitHub Actions workflow `.github/workflows/build-windows.yml` builds a test installer on pushes to this branch or manual dispatch.

## Not yet implemented
- Cross-device sync transport, authentication, pairing, conflict resolution, and sync status UI.
- Automatic import/merge of Android data. The Windows installation starts with its own local database.
- Full hardware validation (receipt/label printers, barcode scanners, camera and microphone permissions) on a real Windows device.

Do not use this test installer as a production migration until Windows storage, backup/restore, POS workflows, and device-specific peripherals are tested. Keep Android as the production source until the Windows test is accepted.
