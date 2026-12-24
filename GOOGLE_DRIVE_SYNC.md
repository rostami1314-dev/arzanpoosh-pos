# Google Drive sync — secure transport test branch

Status: isolated test integration on `feature/google-drive-sync-secure-final`. It is not yet a production-ready automatic two-way POS sync.

## Security and transport

- The existing full backup file `arzanpoosh-backup.json` remains separate and unchanged.
- Each journal operation is encrypted locally with AES-256-GCM before it is sent to Google Drive. Google Drive stores only an encrypted envelope; the operation ID, device ID, sequence, and business data are inside the ciphertext.
- A 16-character minimum shared passphrase is entered separately on both devices for each sync session. It is not written to local storage, the outbox, or Drive. If it is lost, the encrypted operation files cannot be decrypted.
- PBKDF2-HMAC-SHA-256 (310,000 iterations) derives separate AES and HMAC keys. A keyed operation tag gives each encrypted operation a stable opaque filename; it does not expose the plaintext operation ID.
- Use a unique, high-entropy phrase. Do not send it through chat or store it beside the app. A repeated phrase can be reused on both devices.
- The transport validates encrypted envelopes, paginates Drive results, and deduplicates by opaque operation tag.
- Windows refresh tokens are protected by Electron safeStorage. Access tokens remain in Electron's main process and are not passed to the renderer.

## Important limits — do not use live shop data yet

1. This is still a manual encrypted relay, not automatic two-way synchronization.
2. On the first run after installing this branch, an existing non-empty POS database creates one initial snapshot operation. The other device must be a fresh/empty POS database for that initial snapshot to apply. Remote operations are decrypted locally and saved to a separate review inbox. A manual apply action uses a three-way base-value comparison; it applies the complete operation atomically only if all changed rows still match their recorded base values. Conflicts are left unapplied. Financial ledger collections are append-only and cannot be remotely edited or deleted.
3. This is not an automatic merge: every remote operation needs a manual apply action. There is no device revocation/pairing management or retention/compaction. Per-device applied sequence cursors are stored locally to enforce ordered manual apply.
4. The journal captures serialized snapshot deltas with before-values for three-way comparison. Complete mutation coverage, cross-entity invariants, and every business workflow still need end-to-end testing.
5. Drive filenames are not unique at the API level; simultaneous uploads can still create duplicate files. Client-side deduplication handles repeated operation tags when pulling.
6. No real Google account or two-device Android/Windows sync test has been completed.
7. The Windows OAuth bridge needs a Desktop OAuth client ID configured locally through the app panel. It must belong to the same Google Cloud project/app identity used by the Android Drive integration and the Drive API must be enabled.
8. The sync journal, inbox, per-device sequence cursor, and upload state are stored in one extra record in the existing IndexedDB `appdata` object store. The code opens the database without requesting a higher version, so this branch does not upgrade the existing POS database schema. Snapshot and journal changes are committed in the same object-store transaction. The APK still needs the same signing key as the installed APK to update it in place; a fresh CI debug key may not match.

## Windows OAuth setup

Create an OAuth client ID of type **Desktop app** in the same Google Cloud project as the Android Drive integration. Enable the Google Drive API. Do not use the Android OAuth client ID in the desktop app.

In the Windows app, open the backup/settings section and enter the Desktop OAuth client ID in the **Windows Google Drive connection** panel. The app writes `google-oauth.json` to its user-data directory (normally `%APPDATA%\\arzanpoosh-pos`) for you. The equivalent file format is:

```json
{
  "clientId": "YOUR_DESKTOP_OAUTH_CLIENT_ID"
}
```

The Windows panel now asks for both the Desktop OAuth client ID and its matching client secret. The secret is encrypted with Electron safeStorage (Windows-protected storage) in a separate local file; it is never committed to the repository or sent to the renderer after saving. Use the secret shown for that exact OAuth client in Google Cloud. Do not paste credentials into GitHub or chat.

No client ID, secret, or access token is committed to this repository. Do not upload credentials into GitHub.

## First-time two-device setup

1. Install the Android APK over the existing Android app only if its signing certificate matches the currently installed app; make an external JSON backup first.
2. Install the Windows 7 x86 package. Keep its POS data empty for the first import from Android.
3. Create a Desktop OAuth client ID in the same Google Cloud project/app identity used by Android, enable Drive API, and enter the ID in the Windows connection panel.
4. Choose one long private phrase (at least 16 characters) and enter exactly the same phrase on both devices each time you sync. Do not lose it.
5. Run sync on both devices. On the empty Windows device, review and apply the initial snapshot first, then process later operations in sequence.
6. Later local changes can be sent in either direction. Each incoming operation requires manual review and a safe apply; overlapping changes are blocked rather than overwritten.

## Tests

- `node --test tests/sync-journal.test.cjs`
- `node --test tests/google-drive-sync.test.cjs`
- `node --test tests/sync-review.test.cjs`
- `node --test tests/sync-crypto.test.cjs`
- `node --test tests/sync-merge.test.cjs`
- `node --test tests/google-drive-auth.test.cjs`

All Drive tests use mocked responses. They do not prove a real Google account or two-device round trip.
