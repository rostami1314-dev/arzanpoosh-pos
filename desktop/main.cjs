const { app, BrowserWindow, session, shell, ipcMain, safeStorage } = require('electron');
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { createLanSyncServer } = require('./lan-sync-server.cjs');
const { URL } = require('node:url');
const { createGoogleDriveAuth } = require('./google-drive-auth.cjs');
const { ensureFolder, pushEntry, pullEntries } = require('../src/google-drive-sync.js');

const ROOT = path.resolve(__dirname, '..');
const HOST = '127.0.0.1';
const PORT = 41739;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon'
};
let server;
let driveAuth;
let driveConfig = { clientId: '', clientSecret: '' };
let driveConfigError = '';
let syncFolderId = '';
let lanSyncServer = null;
let lanSyncError = '';
let lanSyncToken = '';
const LAN_SYNC_PORT = 41740;

function getLanAddresses() {
  const found = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list || []) {
      if (item && item.family === 'IPv4' && !item.internal) found.push(item.address);
    }
  }
  return Array.from(new Set(found));
}

function startLanSync() {
  const tokenPath = path.join(app.getPath('userData'), 'lan-sync-token.txt');
  try {
    if (fs.existsSync(tokenPath)) lanSyncToken = fs.readFileSync(tokenPath, 'utf8').trim();
    if (!/^[a-f0-9]{64}$/.test(lanSyncToken)) {
      lanSyncToken = crypto.randomBytes(32).toString('hex');
      fs.mkdirSync(path.dirname(tokenPath), { recursive: true });
      fs.writeFileSync(tokenPath, lanSyncToken, { encoding: 'utf8', mode: 0o600 });
    }
    lanSyncServer = createLanSyncServer({ token: lanSyncToken, filePath: path.join(app.getPath('userData'), 'lan-sync-journal.json') });
    return lanSyncServer.start(LAN_SYNC_PORT, '0.0.0.0').catch(error => {
      lanSyncError = error.message || 'LAN sync server failed to start';
      console.error('[ARZANPOOSH_LAN_SYNC]', lanSyncError);
      return null;
    });
  } catch (error) {
    lanSyncError = error.message || 'LAN sync initialization failed';
    console.error('[ARZANPOOSH_LAN_SYNC]', lanSyncError);
    return Promise.resolve(null);
  }
}

function installLanSyncIpc() {
  ipcMain.handle('arzanpoosh-lan-sync:status', event => {
    const senderUrl = event.sender && event.sender.getURL ? event.sender.getURL() : '';
    if (!senderUrl.startsWith(`http://${HOST}:${PORT}/`)) throw new Error('LAN sync status request from an untrusted origin was rejected.');
    return {
      running: !!(lanSyncServer && lanSyncServer.getStats().running),
      error: lanSyncError,
      port: LAN_SYNC_PORT,
      addresses: getLanAddresses(),
      token: lanSyncToken,
      stats: lanSyncServer ? lanSyncServer.getStats() : { entries: 0, nextCursor: 1, protocol: 1, running: false }
    };
  });
}

function startLocalServer() {
  return new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, `http://${HOST}:${PORT}`).pathname); }
      catch { res.writeHead(400); return res.end('Bad request'); }
      if (pathname === '/') pathname = '/index.html';
      const target = path.resolve(ROOT, '.' + pathname);
      if (!target.startsWith(ROOT + path.sep) && target !== path.join(ROOT, 'index.html')) {
        res.writeHead(403); return res.end('Forbidden');
      }
      fs.readFile(target, (err, data) => {
        if (err) { res.writeHead(err.code === 'ENOENT' ? 404 : 500); return res.end('Not found'); }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-cache'
        });
        res.end(data);
      });
    });
    server.once('error', reject);
    server.listen(PORT, HOST, () => resolve());
  });
}

function readDriveConfig() {
  const configPath = path.join(app.getPath('userData'), 'google-oauth.json');
  if (!fs.existsSync(configPath)) return { clientId: '', clientSecret: '' };
  try {
    const value = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return {
      clientId: typeof value.clientId === 'string' ? value.clientId.trim() : '',
      clientSecret: value.clientSecretEncrypted && safeStorage.isEncryptionAvailable()
        ? safeStorage.decryptString(Buffer.from(value.clientSecretEncrypted, 'base64'))
        : (typeof value.clientSecret === 'string' ? value.clientSecret.trim() : '')
    };
  } catch {
    driveConfigError = 'فایل تنظیمات Google OAuth معتبر نیست؛ قالب آن را طبق راهنما اصلاح کنید.';
    return { clientId: '', clientSecret: '' };
  }
}

// Minimal HTTPS adapter for the Drive transport. Tokens remain in Electron's main process.
function driveHttpsFetch(url, options = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.hostname !== 'www.googleapis.com') {
      reject(new Error('درخواست خارج از دامنه مجاز Google Drive رد شد.'));
      return;
    }
    const req = https.request({
      hostname: target.hostname, path: target.pathname + target.search,
      method: options.method || 'GET', headers: options.headers || {}, timeout: 30000
    }, res => {
      const chunks = [];
      let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > 15 * 1024 * 1024) req.destroy(new Error('پاسخ Google Drive بیش از حد بزرگ است.'));
        else chunks.push(chunk);
      });
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode,
          text: async () => body,
          json: async () => JSON.parse(body)
        });
      });
    });
    req.on('timeout', () => req.destroy(new Error('مهلت ارتباط با Google Drive تمام شد.')));
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

function installDriveIpc() {
  driveConfig = readDriveConfig();
  driveAuth = createGoogleDriveAuth({ app, safeStorage, shell, config: driveConfig });
  const assertTrustedSender = event => {
    const senderUrl = event.sender && event.sender.getURL ? event.sender.getURL() : (event.senderFrame && event.senderFrame.url || '');
    if (!senderUrl.startsWith(`http://${HOST}:${PORT}/`)) {
      throw new Error('درخواست Google Drive از مبدأ غیرمجاز رد شد.');
    }
  };
  const token = () => driveAuth.getAccessToken();
  ipcMain.handle('arzanpoosh-drive:authorize', async event => {
    assertTrustedSender(event);
    return driveAuth.authorize();
  });
  ipcMain.handle('arzanpoosh-drive:configure', async (event, credentials) => {
    assertTrustedSender(event);
    const value = credentials && typeof credentials.clientId === 'string' ? credentials.clientId.trim() : '';
    if (!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(value)) {
      throw new Error('شناسه OAuth دسکتاپ معتبر نیست؛ شناسه‌ای با پسوند apps.googleusercontent.com وارد کنید.');
    }
    // Installed desktop OAuth is a public client: PKCE protects the code exchange.
    // Do not require or persist a client secret in the distributed Windows app.
    if (driveAuth) await driveAuth.signOut();
    const configPath = path.join(app.getPath('userData'), 'google-oauth.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify({ clientId: value }, null, 2), { encoding: 'utf8', mode: 0o600 });
    driveConfig = { clientId: value, clientSecret: '' };
    driveConfigError = '';
    driveAuth = createGoogleDriveAuth({ app, safeStorage, shell, config: driveConfig });
    syncFolderId = '';
    return { configured: true };
  });
  ipcMain.handle('arzanpoosh-drive:status', event => {
    assertTrustedSender(event);
    return { configured: !!driveConfig.clientId, configurationError: driveConfigError, ...driveAuth.status() };
  });
  ipcMain.handle('arzanpoosh-drive:ensure-folder', async event => {
    assertTrustedSender(event);
    syncFolderId = await ensureFolder(await token(), driveHttpsFetch);
    return { ready: true };
  });
  ipcMain.handle('arzanpoosh-drive:push-entry', async (event, entry) => {
    assertTrustedSender(event);
    if (!syncFolderId) syncFolderId = await ensureFolder(await token(), driveHttpsFetch);
    return pushEntry(await token(), syncFolderId, entry, driveHttpsFetch);
  });
  ipcMain.handle('arzanpoosh-drive:pull-entries', async event => {
    assertTrustedSender(event);
    if (!syncFolderId) syncFolderId = await ensureFolder(await token(), driveHttpsFetch);
    return pullEntries(await token(), syncFolderId, driveHttpsFetch);
  });
  ipcMain.handle('arzanpoosh-drive:backup-upload', async (event, backup) => {
    assertTrustedSender(event);
    if (!backup || !Array.isArray(backup.products) || !Array.isArray(backup.sales)) {
      throw new Error('ساختار نسخه پشتیبان ارزان‌پوش معتبر نیست.');
    }
    const accessToken = await token();
    const q = encodeURIComponent("name = 'arzanpoosh-backup.json' and trashed = false");
    const listed = await driveHttpsFetch('https://www.googleapis.com/drive/v3/files?q=' + q + '&spaces=drive&fields=files(id,name,modifiedTime)&pageSize=10', {
      headers: { Authorization: 'Bearer ' + accessToken }
    });
    const listData = await listed.json();
    const existing = Array.isArray(listData.files) ? listData.files : [];
    const boundary = '----ArzanPooshDesktopBackup' + Date.now().toString(16);
    const metadata = { name: 'arzanpoosh-backup.json', mimeType: 'application/json' };
    const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(metadata) + '\r\n--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(backup) + '\r\n--' + boundary + '--';
    const isUpdate = existing.length > 0;
    const endpoint = isUpdate
      ? 'https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(existing[0].id) + '?uploadType=multipart'
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
    const saved = await driveHttpsFetch(endpoint, {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'multipart/related; boundary=' + boundary },
      body
    });
    const result = await saved.json();
    if (!result.id) throw new Error('Google Drive شناسه فایل پشتیبان را برنگرداند.');
    return { id: result.id, name: result.name || 'arzanpoosh-backup.json' };
  });
  ipcMain.handle('arzanpoosh-drive:backup-download', async event => {
    assertTrustedSender(event);
    const accessToken = await token();
    const q = encodeURIComponent("name = 'arzanpoosh-backup.json' and trashed = false");
    const listed = await driveHttpsFetch('https://www.googleapis.com/drive/v3/files?q=' + q + '&spaces=drive&fields=files(id,name,modifiedTime)&pageSize=10', {
      headers: { Authorization: 'Bearer ' + accessToken }
    });
    const listData = await listed.json();
    const existing = Array.isArray(listData.files) ? listData.files : [];
    if (!existing.length) throw new Error('فایل پشتیبان ارزان‌پوش در این حساب Google Drive پیدا نشد.');
    const downloaded = await driveHttpsFetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(existing[0].id) + '?alt=media', {
      headers: { Authorization: 'Bearer ' + accessToken }
    });
    const payload = await downloaded.json();
    if (!payload || !Array.isArray(payload.products) || !Array.isArray(payload.sales)) {
      throw new Error('ساختار فایل پشتیبان Google Drive معتبر نیست.');
    }
    return payload;
  });
  ipcMain.handle('arzanpoosh-drive:sign-out', async event => {
    assertTrustedSender(event);
    syncFolderId = '';
    return driveAuth.signOut();
  });
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 980, minHeight: 680,
    show: false, title: 'ارزان‌پوش | مدیریت فروشگاه',
    autoHideMenuBar: true,
    backgroundColor: '#f5f6f8',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true
    }
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`http://${HOST}:${PORT}/`)) event.preventDefault();
  });
  await win.loadURL(`http://${HOST}:${PORT}/index.html`);
  if (process.env.ARZANPOOSH_SYNC_SMOKE === '1') {
    const smoke = await win.webContents.executeJavaScript(`(async () => {
      const api = window.ArzanPooshSyncMerge;
      const script = document.querySelector('script[src*="sync-merge.js"]');
      let resource = null;
      try {
        const response = await fetch('./src/sync-merge.js', { cache: 'no-store' });
        resource = { status: response.status, ok: response.ok, url: response.url, bytes: (await response.text()).length };
      } catch (error) { resource = { error: String(error) }; }
      const diagnostics = {
        href: location.href,
        readyState: document.readyState,
        scriptSrc: script && script.src,
        scriptLoaded: performance.getEntriesByType('resource').filter(x => x.name.includes('sync-merge.js')).map(x => ({name:x.name,duration:x.duration,transferSize:x.transferSize})),
        resource
      };
      if (!api || typeof api.validDelta !== 'function' || typeof api.applyDelta !== 'function') {
        return { ok: false, reason: 'ArzanPooshSyncMerge API is unavailable in the packaged renderer', diagnostics };
      }
      const delta = {
        format: 'arzanpoosh-local-delta-v2',
        collections: { products: { mode: 'by-id', before: [], upsert: [{ id: 'electron-smoke', name: 'runtime-test' }], deleteIds: [] } },
        rootChanges: {}, rootBefore: {}, rootBeforeMissing: [], deletedRootKeys: []
      };
      if (!api.validDelta(delta)) return { ok: false, reason: 'validDelta rejected the smoke delta', diagnostics };
      const applied = api.applyDelta({ products: [] }, delta);
      if (!applied.ok || applied.state.products.length !== 1) return { ok: false, reason: 'applyDelta did not apply the smoke delta', diagnostics };
      const conflict = api.applyDelta({ products: [{ id: 'electron-smoke', name: 'local' }] }, delta);
      if (conflict.ok || conflict.state.products[0].name !== 'local') return { ok: false, reason: 'conflict safety check failed', diagnostics };
      return { ok: true, reason: 'renderer export, apply, and conflict safety passed', diagnostics };
    })()`);
    console.log('[ARZANPOOSH_SYNC_SMOKE] ' + JSON.stringify(smoke));
    app.exit(smoke && smoke.ok ? 0 : 1);
    return;
  }
}

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(['media', 'camera', 'microphone'].includes(permission));
  });
  installDriveIpc();
  installLanSyncIpc();
  await startLocalServer();
  await startLanSync();
  await createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
}).catch(error => {
  console.error('Arzan Poosh startup failed:', error);
  app.quit();
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { if (server) server.close(); if (lanSyncServer) lanSyncServer.stop().catch(() => {}); });
