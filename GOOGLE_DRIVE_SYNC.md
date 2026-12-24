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
