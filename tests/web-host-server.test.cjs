'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createWebHostServer } = require('../desktop/web-host-server.cjs');

test('serves the POS UI on loopback with correct content type', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arzanpoosh-web-'));
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>Arzan Poosh</title>');
  const host = createWebHostServer({ root, host: '127.0.0.1', port: 0 });
  const address = await host.start();
  t.after(async () => {
    await host.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const response = await fetch('http://127.0.0.1:' + address.port + '/');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/html/);
  assert.match(await response.text(), /Arzan Poosh/);
});

test('exposes health status but not internal project files', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arzanpoosh-web-'));
  fs.mkdirSync(path.join(root, 'desktop'));
  fs.writeFileSync(path.join(root, 'desktop', 'secret.cjs'), 'secret');
  const host = createWebHostServer({ root, host: '127.0.0.1', port: 0 });
  const address = await host.start();
  t.after(async () => {
    await host.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const base = 'http://127.0.0.1:' + address.port;
  const health = await fetch(base + '/healthz');
  assert.equal(health.status, 200);
  assert.equal((await health.json()).mode, 'local-ui');
  assert.equal((await fetch(base + '/desktop/secret.cjs')).status, 404);
});

test('rejects unsupported methods and traversal attempts', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arzanpoosh-web-'));
  fs.writeFileSync(path.join(root, 'index.html'), 'ok');
  const host = createWebHostServer({ root, host: '127.0.0.1', port: 0 });
  const address = await host.start();
  t.after(async () => {
    await host.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const base = 'http://127.0.0.1:' + address.port;
  assert.equal((await fetch(base + '/', { method: 'POST' })).status, 405);
  assert.notEqual((await fetch(base + '/%2e%2e%2fpackage.json')).status, 200);
});
