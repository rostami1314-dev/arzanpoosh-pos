'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createLanSyncServer } = require('../desktop/lan-sync-server.cjs');

const makeEntry = (id, deviceId = 'device-a', sequence = 1) => ({
  id, operationId: id, deviceId, sequence, schemaVersion: 2,
  format: 'arzanpoosh-local-journal-entry-v1', createdAt: new Date().toISOString(),
  state: 'queued-local', transportEnabled: false, requiresConflictReview: true,
  delta: { format: 'arzanpoosh-local-delta-v2', collections: {}, rootChanges: {}, rootBefore: {}, rootBeforeMissing: [], deletedRootKeys: [] }
});

async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arzanpoosh-lan-'));
  const token = crypto.randomBytes(32).toString('hex');
  const filePath = path.join(dir, 'journal.json');
  const service = createLanSyncServer({ token, filePath });
  const address = await service.start(0, '127.0.0.1');
  t.after(async () => { await service.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = 'http://127.0.0.1:' + address.port;
  const auth = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  return { service, filePath, base, auth };
}

test('health endpoint is available without exposing journal data', async t => {
  const { base } = await setup(t);
  const response = await fetch(base + '/v1/health');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).service, 'arzanpoosh-lan-sync');
});

test('push requires bearer token and rejects malformed journal entries', async t => {
  const { base, auth } = await setup(t);
  const denied = await fetch(base + '/v1/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entries: [makeEntry('op-1')] }) });
  assert.equal(denied.status, 401);
  const invalid = await fetch(base + '/v1/push', { method: 'POST', headers: auth, body: JSON.stringify({ entries: [{ operationId: 'bad' }] }) });
  assert.equal(invalid.status, 400);
});

test('push is idempotent and pull uses a durable cursor', async t => {
  const { base, auth, filePath } = await setup(t);
  const payload = { entries: [makeEntry('op-1'), makeEntry('op-2', 'device-b', 1)] };
  const first = await fetch(base + '/v1/push', { method: 'POST', headers: auth, body: JSON.stringify(payload) });
  assert.equal(first.status, 200);
  assert.equal((await first.json()).accepted.length, 2);
  const repeated = await fetch(base + '/v1/push', { method: 'POST', headers: auth, body: JSON.stringify(payload) });
  assert.equal((await repeated.json()).duplicateCount, 2);
  const pulled = await fetch(base + '/v1/pull?after=0', { headers: { Authorization: auth.Authorization } });
  const body = await pulled.json();
  assert.equal(body.entries.length, 2);
  assert.equal(body.nextCursor, 2);
  assert.equal(fs.existsSync(filePath), true);
});

test('journal survives server restart', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arzanpoosh-lan-restart-'));
  const token = crypto.randomBytes(32).toString('hex');
  const filePath = path.join(dir, 'journal.json');
  const first = createLanSyncServer({ token, filePath });
  const a = await first.start(0, '127.0.0.1');
  await fetch('http://127.0.0.1:' + a.port + '/v1/push', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ entries: [makeEntry('durable-op')] })
  });
  await first.stop();
  const second = createLanSyncServer({ token, filePath });
  const b = await second.start(0, '127.0.0.1');
  const pulled = await fetch('http://127.0.0.1:' + b.port + '/v1/pull?after=0', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal((await pulled.json()).entries[0].entry.operationId, 'durable-op');
  await second.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});
