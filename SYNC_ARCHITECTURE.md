# Arzan Poosh — Offline-First Multi-Device Sync Architecture

Status: design foundation only. This branch must not change the stable Android application until the sync engine has passed isolated tests.

## Current baseline
- The application is a web application packaged for Android with Capacitor.
- Primary application data is stored as a serialized database snapshot in IndexedDB.
- A service worker provides offline web caching.
- There is no existing two-way multi-device synchronization engine.
- Invoice numbers are currently calculated from the maximum local invoice number; this is unsafe when two devices create invoices independently while offline.

## Product requirements
1. Android and Windows are independent clients. Either client remains usable while the other is powered off.
2. All POS workflows remain available on both clients: products/variants/barcodes, inventory movements, sales, split payments, returns/exchanges, purchases, customers/suppliers, cash/expenses, reports, audit, and backups.
3. Local writes complete without internet. Sync is asynchronous and never blocks normal offline work.
4. Sync works after reconnection, including after several days offline and in either device order.
5. The system must not silently overwrite data, duplicate business operations, or resurrect deleted records.
6. No cloud provider, paid service, endpoint, credential, or transfer of real shop data is assumed by this design.
7. The stable Android branch remains untouched during initial implementation and testing.

## Proposed architecture

### Client storage
Keep the existing IndexedDB data model as the local source of truth initially. Introduce a versioned sync metadata store separately, so the first sync implementation does not rewrite the current serialized POS snapshot.

Each client receives a persistent random deviceId generated once and stored locally. Each local mutation creates a durable outbox entry containing:
- globally unique operationId (UUID);
- deviceId and monotonically increasing per-device sequence;
- entity type and entity ID;
- operation type (create/update/delete);
- base version or prior revision where available;
- timestamp for diagnostics only, not conflict authority;
- payload or safe reference to the resulting entity snapshot;
- delivery state and retry metadata.

The outbox write and business mutation must be committed as one logical operation. If that cannot be guaranteed with the current snapshot storage, use a recoverable journal and reconciliation step before enabling sync.

### Sync protocol
Use an authenticated HTTPS sync API as the durable relay for devices in different locations. A local Wi-Fi peer-to-peer path may be added later as an optimization, but must use the same operation protocol and must not be required for correctness.

The client protocol should support device registration, idempotent batch upload, server acknowledgements, cursor-based download, safe retry after timeout/restart, delete tombstones, integrity checks, and schema-version negotiation.

Server acceptance is idempotent: receiving the same operationId repeatedly must not apply it more than once. Client acknowledgement is recorded only after the server confirms durable acceptance.

### Conflict policy
Do not use blanket last-write-wins merging for the whole database.
- Append-only business events (sales, payments, returns, purchase events, stock movements, audit events) use globally unique event IDs and idempotent application.
- Product/customer/supplier descriptive fields use field-aware revisions. Conflicting edits to the same field are surfaced for review or resolved by a documented deterministic rule; unrelated field changes may merge.
- Inventory is derived from uniquely identified stock movements and corrections. Concurrent sales that exceed available stock are flagged as a stock conflict; the system must not silently invent stock or discard a sale.
- Deletes use tombstones and are not physically purged until all registered devices acknowledge the deletion or retention policy permits it.
- Referential integrity (sale items, returns linked to sales, barcode assignments, stock units, and ledger references) is validated before applying a batch.

### Invoice identity
Keep a globally unique immutable invoice ID (UUID) as the true identity. Human-readable invoice numbers must use a collision-safe scheme, such as a device prefix plus local sequence, or relay allocation when online. Offline-created invoices must never rely on the current local maximum invoice number. Existing historical invoice numbers remain unchanged.

### Security and privacy
- Use TLS for all internet sync.
- Pair devices through a short-lived pairing code or equivalent explicit approval.
- Authenticate each device separately and support revocation.
- Encrypt sensitive data in transit and restrict server access to the minimum required.
- Do not log customer names, phone numbers, invoice contents, or payment details in operational logs.
- Do not store card credentials or terminal secrets in sync payloads.
- Select hosting only after reviewing free-tier limits, data location, backup/export, security, and long-term cost. A free tier is not a guarantee of permanent free service.

## Windows client
Build a Windows desktop shell around the shared web application core. Evaluate a lightweight Tauri/Electron wrapper after dependency and build review. Keep platform-specific code isolated and do not fork business logic. Windows has its own local database and device identity.

## Safe implementation sequence
1. Add sync design and test fixtures on this feature branch only.
2. Add device identity and a separate durable outbox without changing existing POS behavior.
3. Instrument every mutation path, including critical operations and deletes; prove no write can bypass the journal.
4. Build and test a pure sync engine with two simulated clients and an in-memory relay.
5. Test duplicate delivery, retries, out-of-order batches, long offline periods, concurrent edits, concurrent sales, deletes, returns, and schema upgrades.
6. Add the authenticated HTTPS relay only after choosing and reviewing the hosting/security model.
7. Build the Windows shell using the shared application core.
8. Test Android ↔ Windows sync with synthetic data; test backup/restore and rollback.
9. Only then consider a controlled release. Never auto-merge this branch into main or replace the stable APK before explicit verification.

## Release gates
- Stable Android main branch and current APK remain unchanged.
- Existing data migration is not required merely to enable sync metadata.
- Every operation is idempotent and recoverable after process termination.
- No silent loss, duplicate sale/payment, or deletion resurrection in the test suite.
- Inventory and financial totals reconcile after synchronization.
- Pairing, revocation, transport security, and backup/restore are verified.
- A user-visible sync status explains pending, synced, and conflicted changes.


## Implemented on the isolated feature branch (not yet a sync release)

- IndexedDB schema version 2 adds separate `sync_meta` and `sync_outbox` object stores while retaining the existing `appdata` record and database name.
- A persistent per-installation device identity and monotonically increasing local sequence are created in the metadata store.
- Every successful changed POS snapshot is diffed against the last persisted snapshot. The resulting local delta records entity upserts, delete tombstones, and root-object replacements.
- The POS snapshot, sequence increment, and journal entry are written in one IndexedDB read/write transaction. Duplicate delivery identifiers are generated for future idempotent transport.
- If journal creation or writing fails, the app pauses journaling and retries the POS snapshot write without sync metadata. The journal must never block local POS persistence.
- Journal entries are explicitly marked `queued-local`, `transportEnabled:false`, and `requiresConflictReview:true`. No network requests or cloud credentials are present. These records are not yet safe to replay or merge between devices.
- The Android build copies and caches the new helper module; unit tests run in the build workflow.

Before enabling a relay, the implementation still needs mutation-coverage verification, a reviewed merge/apply engine, outbox retention/compaction policy, secure pairing/authentication, server acknowledgements/cursors, and multi-device integration tests. The local journal can grow over time; do not enable long-term sync until retention and recovery behavior are implemented and tested.


## Network availability and fallback (confirmed requirement)
The sync transport must be network-agnostic and use the currently available internet route; it must not bind to the shop Wi-Fi SSID or a fixed local IP.

1. Preferred path: both clients use the shop Wi-Fi and sync with the same authenticated HTTPS relay.
2. Fallback path: if shop Wi-Fi or its internet connection is unavailable, the laptop may connect to the Android phone's mobile hotspot. The laptop then reaches the same HTTPS relay over the phone's mobile-data connection. No separate pairing or second database is created merely because the network changed.
3. If the phone is providing the hotspot, it can also sync over its mobile-data connection. If the phone is not available, Windows can use any other internet connection.
4. If there is no internet route at all, both clients continue local offline work and retain their outbox entries. They resume upload/download automatically with bounded retry/backoff when internet returns.
5. A network change must not reset device identity, clear pending operations, duplicate transactions, or mark entries synced before durable server acknowledgement.
6. Show a clear status: online/syncing, offline with pending changes, fully synced, or conflict needs review. Warn about mobile-data usage and allow sync-on-mobile to be controlled by the user; do not silently upload large backups over mobile data.

The hotspot is only an internet connection for the laptop. It is not the sync server and does not make the phone a required always-on host. The relay remains the independent rendezvous point, so either device may be powered off.
