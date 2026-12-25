'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const DEFAULT_ALLOWED_ORIGINS = [
  'capacitor://localhost', 'http://localhost', 'https://localhost',
  'http://127.0.0.1:41739'
];
const MAX_ENTRIES_PER_PUSH = 100;
const MAX_JOURNAL_ENTRIES = 20000;

function safeEqual(a, b) {
  const crypto = require('crypto');
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function validEntry(envelope) {
  // The LAN relay stores opaque AES-GCM envelopes only; journal plaintext never crosses this service.
  return !!envelope && typeof envelope === 'object' && !Array.isArray(envelope) &&
    envelope.format === 'arzanpoosh-encrypted-operation-v1' && envelope.version === 1 &&
    typeof envelope.operationTag === 'string' && /^[a-f0-9]{64}$/.test(envelope.operationTag) &&
    typeof envelope.iv === 'string' && /^[A-Za-z0-9+/]{16}$/.test(envelope.iv) &&
    typeof envelope.ciphertext === 'string' && envelope.ciphertext.length >= 24 && envelope.ciphertext.length <= 16 * 1024 * 1024;
}

function createLanSyncServer(options) {
  if (!options || typeof options.token !== 'string' || options.token.length < 32) {
    throw new Error('LAN sync requires a strong pairing token of at least 32 characters.');
  }
  if (!options.filePath) throw new Error('LAN sync journal path is required.');

  const token = options.token;
  const allowedOrigins = new Set(Array.isArray(options.allowedOrigins) ? options.allowedOrigins : DEFAULT_ALLOWED_ORIGINS);
  const filePath = path.resolve(options.filePath);
  let rows = [];
  let nextCursor = 1;
  let started = false;
  let server = null;
  let queue = Promise.resolve();

  async function load() {
    try {
      const parsed = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
      if (!parsed || parsed.format !== 'arzanpoosh-lan-journal-v1' || !Array.isArray(parsed.entries) ||
          !Number.isSafeInteger(parsed.nextCursor) || parsed.nextCursor < 1 ||
          parsed.entries.some(row => !row || !Number.isSafeInteger(row.cursor) || !validEntry(row.envelope))) {
        throw new Error('Stored LAN journal has an invalid format; original file was left untouched.');
      }
      rows = parsed.entries;
      nextCursor = parsed.nextCursor;
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
  }

  async function persistState(entries, cursor) {
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    const temp = filePath + '.tmp';
    const payload = JSON.stringify({ format: 'arzanpoosh-lan-journal-v1', nextCursor: cursor, entries });
    await fs.promises.writeFile(temp, payload, { encoding: 'utf8', mode: 0o600 });
    await fs.promises.rename(temp, filePath);
  }

  function send(res, status, payload) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Vary': 'Origin'
    });
    res.end(JSON.stringify(payload));
  }

  function authorized(req) {
    const header = req.headers.authorization || '';
    return header.startsWith('Bearer ') && safeEqual(header.slice(7), token);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(Object.assign(new Error('Invalid JSON body.'), { status: 400 })); }
      });
      req.on('error', reject);
    });
  }

  async function handle(req, res) {
    const origin = req.headers.origin || '';
    if (origin && !allowedOrigins.has(origin)) return send(res, 403, { error: 'origin-not-allowed' });
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') return send(res, 204, {});
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/v1/health' && req.method === 'GET') {
      return send(res, 200, { ok: true, service: 'arzanpoosh-lan-sync', protocol: 1 });
    }
    if (!['/v1/push', '/v1/pull'].includes(url.pathname)) return send(res, 404, { error: 'not-found' });
    if (!authorized(req)) return send(res, 401, { error: 'unauthorized' });

    if (url.pathname === '/v1/push' && req.method === 'POST') {
      const body = await readBody(req);
      const incoming = Array.isArray(body) ? body : body && body.entries;
      if (!Array.isArray(incoming) || incoming.length > MAX_ENTRIES_PER_PUSH || incoming.some(entry => !validEntry(entry))) {
        return send(res, 400, { error: 'invalid-entry-batch' });
      }
      const operation = queue.catch(() => {}).then(async () => {
        const known = new Set(rows.map(row => row.operationTag));
        const stagedRows = rows.slice();
        let stagedCursor = nextCursor;
        const accepted = [];
        for (const entry of incoming) {
          if (known.has(entry.operationTag)) continue;
          if (stagedRows.length >= MAX_JOURNAL_ENTRIES) throw Object.assign(new Error('LAN journal is full; export a backup before continuing.'), { status: 507 });
          const row = { cursor: stagedCursor++, operationTag: entry.operationTag, envelope: entry };
          stagedRows.push(row);
          known.add(entry.operationTag);
          accepted.push({ operationTag: entry.operationTag, cursor: row.cursor });
        }
        if (accepted.length) {
          await persistState(stagedRows, stagedCursor);
          rows = stagedRows;
          nextCursor = stagedCursor;
        }
        return accepted;
      });
      queue = operation.catch(() => {});
      const result = await operation;
      return send(res, 200, { accepted: result, duplicateCount: incoming.length - result.length });
    }

    if (url.pathname === '/v1/pull' && req.method === 'GET') {
      const after = Number(url.searchParams.get('after') || 0);
      if (!Number.isSafeInteger(after) || after < 0) return send(res, 400, { error: 'invalid-cursor' });
      const entries = rows.filter(row => row.cursor > after).slice(0, MAX_ENTRIES_PER_PUSH);
      return send(res, 200, {
        entries: entries.map(row => ({ cursor: row.cursor, envelope: row.envelope })),
        nextCursor: entries.length ? entries[entries.length - 1].cursor : after,
        hasMore: rows.some(row => row.cursor > (entries.length ? entries[entries.length - 1].cursor : after))
      });
    }
    return send(res, 405, { error: 'method-not-allowed' });
  }

  return {
    async start(port = 41740, host = '0.0.0.0') {
      if (started) return server.address();
      await load();
      server = http.createServer((req, res) => {
        handle(req, res).catch(error => {
          if (!res.headersSent) send(res, error.status || 500, { error: error.status ? error.message : 'internal-error' });
          else res.destroy();
        });
      });
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, resolve);
      });
      started = true;
      return server.address();
    },
    async stop() {
      if (!server || !started) return;
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      started = false;
      server = null;
    },
    getStats() { return { entries: rows.length, nextCursor, protocol: 1, running: started }; }
  };
}

module.exports = { createLanSyncServer, validEntry, MAX_BODY_BYTES, MAX_ENTRIES_PER_PUSH };
