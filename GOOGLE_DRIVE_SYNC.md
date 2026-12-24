# Google Drive sync transport prototype

Status: isolated prototype on `feature/google-drive-sync-prototype`. It is not enabled in the POS UI and does not change the stable Android or Windows builds.

## Design

- Uses the existing Google Drive OAuth scope `drive.file`; it creates/reads only files created by this application.
- Creates a dedicated `ArzanPoosh Sync` folder, separate from `arzanpoosh-backup.json`.
- Stores each journal operation as an immutable JSON file named from its operation ID. It never overwrites the full backup file.
- Pull validates the journal envelope, paginates Drive results, and deduplicates repeated operation IDs.
- The transport does not apply or merge entries. No remote data is written into the POS database.

## Important limitations

1. Google Drive file names are not unique and this client-side existence check cannot prevent two devices racing to upload the same operation ID. Pull deduplicates; a later relay should add stronger idempotency.
2. There is no cursor/acknowledgement state, retention/compaction, pairing UX, or conflict-resolution/apply engine.
3. The current Android authorization bridge exists, but the Windows desktop build has no matching Google OAuth bridge yet.
4. The local journal currently captures serialized snapshot deltas; mutation coverage and safe entity-specific merge semantics are not yet proven.
5. The current journal marks entries `transportEnabled:false` and `requiresConflictReview:true`. This prototype intentionally does not change those safety flags.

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

The Windows bridge is not yet connected to a user-facing sync screen, and remote operations are not applied to POS data. The existing Android Drive backup and its `arzanpoosh-backup.json` file are unchanged.
