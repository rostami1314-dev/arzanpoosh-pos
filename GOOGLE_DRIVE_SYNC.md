# Google Drive sync transport prototype

Status: isolated test integration on `feature/google-drive-sync-windows-integration`. A manual relay screen is present on this branch only. It does not replace the stable Android or Windows builds.

## Design

- Uses the existing Google Drive OAuth scope `drive.file`; it creates/reads only files created by this application.
- Creates a dedicated `ArzanPoosh Sync` folder, separate from `arzanpoosh-backup.json`.
- Stores each journal operation as an immutable JSON file named from its operation ID. It never overwrites the full backup file.
- The current payload files are JSON and do not yet have application-level end-to-end encryption or device pairing. Use synthetic data only until a shared encryption key and pairing/revocation workflow are implemented.
- Pull validates the journal envelope, paginates Drive results, and deduplicates repeated operation IDs.
- The transport does not apply or merge entries. No remote data is written into the POS database.

## Important limitations

1. Google Drive file names are not unique and this client-side existence check cannot prevent two devices racing to upload the same operation ID. Pull deduplicates; a later relay should add stronger idempotency.
2. There is no cursor/acknowledgement state, retention/compaction, pairing UX, or final conflict-resolution/apply engine.
3. Windows OAuth is implemented in this test branch but requires a Desktop OAuth client ID configured locally in the same Google Cloud project as the Android Drive integration.
4. The local journal currently captures serialized snapshot deltas; mutation coverage and safe entity-specific merge semantics are not yet proven.
5. The journal marks entries `requiresConflictReview:true`. The sync screen is manual-only; it stores remote entries in a separate review inbox and never applies them to POS data.

## Manual prototype tests

Run `node --test tests/google-drive-sync.test.cjs`. Tests use mocked Drive responses and never contact a real Google account.


## Windows OAuth bridge (test branch only)

Windows now has an isolated OAuth bridge in Electron's main process. It uses the system browser, authorization-code flow with PKCE, a state-checked callback on 127.0.0.1, and Electron safeStorage encryption for the refresh token. The access token is never exposed to the renderer. The preload bridge exposes only authorize/status/folder/push/pull/sign-out operations.

Before testing on Windows, the user must configure a Google Cloud **Desktop app** OAuth client and enable the Google Drive API. Place a `google-oauth.json` file in the app user-data directory (normally `%APPDATA%\\arzanpoosh-pos`) containing:

```json
{
  "clientId": "YOUR_DESKTOP_OAUTH_CLIENT_ID"
}
```

Do not commit the client ID file, client secret, or tokens. No OAuth client ID is included in this repository. A client secret may be added to this local file only if required by the Google Desktop client configuration.

The manual sync screen uses this bridge on Windows. Remote operations are saved in a separate review inbox and are not applied to POS data. The existing Android Drive backup and its `arzanpoosh-backup.json` file are unchanged.
