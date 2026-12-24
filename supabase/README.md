# Sync relay setup (staging only)

This folder contains the first server-side schema proposal for the Arzan Poosh multi-device relay.

## What this provides
- Per-account device registration and revocation.
- A private, account-scoped operation inbox.
- Idempotent batch acceptance using operation IDs and per-device sequence numbers.
- Server-assigned cursors for incremental download.
- Authenticated RPC access only; anonymous users cannot call the relay.
- The server stores journal operations. It does **not** merge or apply them to the POS database.

## Important status
This migration is not deployed to any Supabase project. No Supabase project, credentials, URL, keys, account, or billing plan have been selected or configured. The Android app does not call these RPCs yet. The local journal remains transport-disabled. Do not treat this as working multi-device synchronization or send real shop data to it.

## Network behavior
Both devices connect to the same HTTPS relay, regardless of their current network:
- shop Wi-Fi;
- laptop connected to the phone's mobile hotspot;
- another trusted internet connection.
The hotspot is only the laptop's internet path; it is not the sync server. If no internet is available, local work remains local and pending journal entries wait for reconnection.

## Staging setup after provider approval
1. Create a dedicated Supabase project and review its region, privacy terms, backups, free-tier quotas, and current pricing.
2. Apply `migrations/202612240001_sync_relay.sql` using the Supabase SQL editor or reviewed migration tooling.
3. Enable an authentication method and create a test account. Never place the service-role key in the Android or Windows client.
4. Verify that unauthenticated RPC calls fail; authenticated device registration succeeds; another account cannot read the first account's operations; revoked devices cannot upload.
5. Test repeated operation uploads, sequence collisions, empty batches, cursor paging, and device revocation using synthetic data only.
6. Implement client authentication/pairing and RPC transport, then add a merge/apply engine. Do not replay deltas into the live POS snapshot until the merge engine has separate tests for sales, payments, stock movements, returns, deletes, and schema upgrades.

## RPC contract
- `arzan_sync_register_device(p_device_id, p_label)`
- `arzan_sync_push_batch(p_device_id, p_operations)`
- `arzan_sync_pull_batch(p_after_cursor, p_limit)`
- `arzan_sync_revoke_device(p_device_id)`

Push payloads are arrays of the local journal envelopes. The server validates ownership, device identity, operation ID and sequence uniqueness, and idempotent retries. A successful upload means the relay durably accepted the operation; it does not mean the other client has safely applied it.

## Not yet implemented
- Actual Supabase project deployment or provider selection.
- User sign-in, secure pairing, token refresh, device list UI and revocation UI.
- Client-side upload/download transport, retry/backoff and cursor persistence.
- Conflict-aware merge/apply logic and tombstone retention/compaction.
- Windows desktop packaging and Android/Windows integration tests.
