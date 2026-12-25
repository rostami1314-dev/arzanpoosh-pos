'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createLanSyncServer } = require('../desktop/lan-sync-server.cjs');

const makeEnvelope = id => ({
  format: 'arzanpoosh-encrypted-operation-v1', version: 1,
  operationTag: id.padEnd(64, 'a').slice(0, 64), iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'A'.repeat(32)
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


test('CORS is restricted to the Android app and local Windows browser origins', async t => {
  const { base } = await setup(t);
  const denied = await fetch(base + '/v1/health', { headers: { Origin: 'https://untrusted.example' } });
  assert.equal(denied.status, 403);
  const allowed = await fetch(base + '/v1/health', { headers: { Origin: 'capacitor://localhost' } });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'capacitor://localhost');
});

test('health endpoint is available without exposing journal data', async t => {
  const { base } = await setup(t);
  const response = await fetch(base + '/v1/health');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).service, 'arzanpoosh-lan-sync');
});

test('push requires bearer token and rejects malformed journal entries', async t => {
  const { base, auth } = await setup(t);
  const denied = await fetch(base + '/v1/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entries: [makeEnvelope('op-1')] }) });
  assert.equal(denied.status, 401);
  const invalid = await fetch(base + '/v1/push', { method: 'POST', headers: auth, body: JSON.stringify({ entries: [{ operationTag: 'bad' }] }) });
  assert.equal(invalid.status, 400);
});

test('push is idempotent and pull uses a durable cursor', async t => {
  const { base, auth, filePath } = await setup(t);
  const payload = { entries: [makeEnvelope('op-1'), makeEnvelope('op-2')] };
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
    body: JSON.stringify({ entries: [makeEnvelope('durable-op')] })
  });
  await first.stop();
  const second = createLanSyncServer({ token, filePath });
  const b = await second.start(0, '127.0.0.1');
  const pulled = await fetch('http://127.0.0.1:' + b.port + '/v1/pull?after=0', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal((await pulled.json()).entries[0].envelope.operationTag, 'durable-op'.padEnd(64, 'a').slice(0, 64));
  await second.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('failed journal persistence does not poison the queue or accept lost entries', async t => {
  const { base, auth, filePath } = await setup(t);
  fs.mkdirSync(filePath);
  const entry = makeEnvelope('retry-after-disk-error');
  const failed = await fetch(base + '/v1/push', {
    method: 'POST', headers: auth, body: JSON.stringify({ entries: [entry] })
  });
  assert.equal(failed.status, 500);
  fs.rmSync(filePath, { recursive: true, force: true });
  const retried = await fetch(base + '/v1/push', {
    method: 'POST', headers: auth, body: JSON.stringify({ entries: [entry] })
  });
  assert.equal(retried.status, 200);
  assert.equal((await retried.json()).accepted.length, 1);
  const pulled = await fetch(base + '/v1/pull?after=0', { headers: { Authorization: auth.Authorization } });
  assert.equal((await pulled.json()).entries.length, 1);
});
