# Windows browser edition and in-store LAN sync

## Current implementation milestone

- The Windows browser host serves the existing POS UI on loopback only:
  `http://127.0.0.1:41739`.
- The host has a small health endpoint at `/healthz`.
- Internal project directories such as `desktop`, `tests`, `.git`, and `node_modules` are not served.
- The host does not expose a LAN API and does not pair Android devices yet.
- The existing Electron app and Android Capacitor project are intentionally unchanged.

## Intended deployment

The Windows computer will run a small local service and open the POS UI in a browser. Android remains an installable Capacitor app. Both devices will use the shop Wi-Fi network; internet access must not be required for local sales.

Google Drive remains a separate optional backup/restore destination. It is not the LAN synchronization transport.

## Required work before store use

1. Confirm a Node.js x86 runtime that actually runs on Windows 7 SP1. Do not assume a current Node release supports Windows 7.
2. Add a pairing flow with revocable device credentials. Never display or ship a reusable LAN bearer secret in the web page.
3. Secure the LAN transport, including request authentication, replay protection, strict origin handling, and encrypted operation envelopes.
4. Implement Android outbox push/pull, durable per-device cursors, acknowledgements, retry after disconnect, and duplicate suppression.
5. Apply financial and inventory changes through conflict review. Never use blind last-write-wins for sales, returns, cash, or stock.
6. Test Android-to-Windows and Windows-to-Android flows, restart recovery, offline operation, backup/restore, and the actual Windows 7 32-bit machine.

## Start

Run `start-windows-web.bat` or `npm run windows:web` from a compatible Node.js installation. Then open the local address printed in the console.
