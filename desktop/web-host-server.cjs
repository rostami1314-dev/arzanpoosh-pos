'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

const BLOCKED_TOP_LEVEL = new Set([
  '.git', '.github', 'android', 'desktop', 'dist', 'node_modules', 'tests'
]);

function createWebHostServer(options) {
  if (!options || !options.root) throw new Error('Web host root directory is required.');
  const root = path.resolve(options.root);
  const realRoot = fs.realpathSync(root);
  const host = options.host || '127.0.0.1';
  const port = Number.isInteger(options.port) ? options.port : 41739;
  let server = null;

  function send(res, status, body, type) {
    res.writeHead(status, {
      'Content-Type': type || 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'no-referrer'
    });
    res.end(body);
  }

  async function handle(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return send(res, 405, 'Method not allowed');
    }

    let pathname;
    try {
      const rawPath = String(req.url || '/').split('?')[0].split('#')[0];
      pathname = decodeURIComponent(rawPath);
    } catch (_) {
      return send(res, 400, 'Bad request');
    }
    if (pathname === '/healthz') {
      return send(res, 200, JSON.stringify({ ok: true, service: 'arzanpoosh-windows-web', mode: 'local-ui' }),
        'application/json; charset=utf-8');
    }
    if (pathname === '/') pathname = '/index.html';
    if (pathname.indexOf(String.fromCharCode(92)) !== -1 || pathname.indexOf(String.fromCharCode(0)) !== -1) {
      return send(res, 400, 'Bad request');
    }

    const relative = pathname.charAt(0) === '/' ? pathname.slice(1) : pathname;
    const first = relative.split('/')[0];
    if (!relative || BLOCKED_TOP_LEVEL.has(first)) return send(res, 404, 'Not found');

    const target = path.resolve(root, relative);
    if (target !== root && target.indexOf(root + path.sep) !== 0) {
      return send(res, 403, 'Forbidden');
    }

    fs.realpath(target, (realError, realTarget) => {
      if (realError || (realTarget !== realRoot && realTarget.indexOf(realRoot + path.sep) !== 0)) {
        return send(res, 404, 'Not found');
      }
      fs.stat(realTarget, (statError, stat) => {
        if (statError || !stat.isFile()) return send(res, 404, 'Not found');
        fs.readFile(realTarget, (readError, data) => {
        if (readError) return send(res, 500, 'Unable to read file');
        const type = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': type,
          'Content-Length': data.length,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'SAMEORIGIN',
          'Referrer-Policy': 'no-referrer'
        });
          res.end(req.method === 'HEAD' ? undefined : data);
        });
      });
    });
  }

  return {
    start() {
      if (server) return Promise.resolve(server.address());
      return new Promise((resolve, reject) => {
        server = http.createServer((req, res) => {
          handle(req, res).catch(() => {
            if (!res.headersSent) send(res, 500, 'Internal server error');
            else res.destroy();
          });
        });
        server.once('error', error => {
          server = null;
          reject(error);
        });
        server.listen(port, host, () => resolve(server.address()));
      });
    },
    stop() {
      if (!server) return Promise.resolve();
      const current = server;
      server = null;
      return new Promise((resolve, reject) => {
        current.close(error => error ? reject(error) : resolve());
      });
    }
  };
}

module.exports = { createWebHostServer, MIME };
