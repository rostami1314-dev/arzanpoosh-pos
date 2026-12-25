'use strict';
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const { URL, URLSearchParams } = require('node:url');

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';

function base64url(value) {
  return Buffer.from(value).toString('base64').replace(/=/g, '').split('+').join('-').split('/').join('_');
}
function createPkce() {
  const verifier = base64url(crypto.randomBytes(48));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}
function buildAuthorizationUrl({ clientId, redirectUri, state, challenge }) {
  const url = new URL(AUTH_ENDPOINT);
  for (const [key, value] of Object.entries({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code',
    scope: SCOPE, state, code_challenge: challenge, code_challenge_method: 'S256',
    access_type: 'offline', prompt: 'consent'
  })) url.searchParams.set(key, value);
  return url.toString();
}
function httpsJson(url, form) {
  return new Promise((resolve, reject) => {
    const body = new URLSearchParams(form).toString();
    const target = new URL(url);
    const req = https.request({
      protocol: target.protocol, hostname: target.hostname, path: target.pathname + target.search,
      method: 'POST', headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(body)
      }, timeout: 20000
    }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { raw += chunk; if (raw.length > 65536) req.destroy(new Error('Google token response too large')); });
      res.on('end', () => {
        let data;
        try { data = JSON.parse(raw); } catch { return reject(new Error('پاسخ سرویس ورود گوگل قابل‌خواندن نیست.')); }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error('ورود گوگل ناموفق بود: ' + String(data.error_description || data.error || res.statusCode).slice(0, 180)));
        }
        resolve(data);
      });
    });
    req.on('timeout', () => req.destroy(new Error('مهلت ارتباط با گوگل تمام شد.')));
    req.on('error', reject);
    req.end(body);
  });
}
function createGoogleDriveAuth({ app, safeStorage, shell, config }) {
  const tokenPath = path.join(app.getPath('userData'), 'google-drive-refresh.enc');
  let accessToken = '';
  let accessExpiresAt = 0;
  let refreshToken = '';
  let authInFlight = null;

  function readRefreshToken() {
    if (refreshToken) return refreshToken;
    if (!fs.existsSync(tokenPath)) return '';
    if (!safeStorage.isEncryptionAvailable()) throw new Error('ذخیره‌سازی امن ویندوز در دسترس نیست؛ ورود امن متوقف شد.');
    refreshToken = safeStorage.decryptString(fs.readFileSync(tokenPath));
    return refreshToken;
  }
  function saveRefreshToken(value) {
    if (!value) return;
    if (!safeStorage.isEncryptionAvailable()) throw new Error('رمزنگاری امن ویندوز در دسترس نیست؛ توکن ذخیره نشد.');
    const encrypted = safeStorage.encryptString(value);
    fs.mkdirSync(path.dirname(tokenPath), { recursive: true });
    fs.writeFileSync(tokenPath, encrypted, { mode: 0o600 });
    refreshToken = value;
  }
  function clearTokens() {
    accessToken = ''; accessExpiresAt = 0; refreshToken = '';
    try { fs.unlinkSync(tokenPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  async function exchange(form) {
    const data = await httpsJson(TOKEN_ENDPOINT, form);
    if (!data.access_token) throw new Error('گوگل توکن دسترسی برنگرداند.');
    accessToken = data.access_token;
    accessExpiresAt = Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000;
    if (data.refresh_token) saveRefreshToken(data.refresh_token);
    return accessToken;
  }
  async function refresh() {
    const stored = readRefreshToken();
    if (!stored) return '';
    const form = { client_id: config.clientId, grant_type: 'refresh_token', refresh_token: stored };
    if (config.clientSecret) form.client_secret = config.clientSecret;
    return exchange(form);
  }
  async function browserAuthorization() {
    if (!config.clientId) throw new Error('برای اتصال ویندوز، فایل google-oauth.json با clientId باید در پوشه اطلاعات برنامه قرار بگیرد. راهنما در GOOGLE_DRIVE_SYNC.md است.');
    const pkce = createPkce();
    const state = base64url(crypto.randomBytes(32));
    const server = http.createServer();
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    const redirectUri = 'http://127.0.0.1:' + address.port + '/oauth2callback';
    let callbackTimer;
    const callback = new Promise((resolve, reject) => {
      callbackTimer = setTimeout(() => reject(new Error('زمان ورود به حساب گوگل به پایان رسید.')), 180000);
      server.on('request', (req, res) => {
        const incoming = new URL(req.url, redirectUri);
        if (incoming.pathname !== '/oauth2callback') { res.writeHead(404); res.end(); return; }
        if (incoming.searchParams.get('state') !== state) {
          res.writeHead(400); res.end('Invalid state'); clearTimeout(callbackTimer);
          reject(new Error('پاسخ ورود گوگل معتبر نبود؛ برای امنیت درخواست متوقف شد.')); return;
        }
        const error = incoming.searchParams.get('error');
        const code = incoming.searchParams.get('code');
        res.writeHead(error || !code ? 400 : 200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(error || !code ? 'Google sign-in was not completed. You can close this window.' : 'Arzan Poosh connected. You can close this window.');
        clearTimeout(callbackTimer);
        if (error) reject(new Error('ورود گوگل لغو شد: ' + error));
        else resolve(code);
      });
    });
    try {
      await shell.openExternal(buildAuthorizationUrl({ clientId: config.clientId, redirectUri, state, challenge: pkce.challenge }));
      const code = await callback;
      const form = { code, client_id: config.clientId, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: pkce.verifier };
      if (config.clientSecret) form.client_secret = config.clientSecret;
      return await exchange(form);
    } finally {
      clearTimeout(callbackTimer);
      server.close();
    }
  }
  async function authorize() {
    if (authInFlight) { await authInFlight; return { connected: true }; }
    authInFlight = (async () => {
      if (!config.clientId) throw new Error('تنظیمات OAuth ویندوز هنوز انجام نشده است؛ راهنمای GOOGLE_DRIVE_SYNC.md را ببینید.');
      if (readRefreshToken()) {
        try { return await refresh(); } catch (error) {
          if (/invalid_grant|invalid_token|revoked/i.test(String(error && error.message))) clearTokens();
          else throw error;
        }
      }
      return browserAuthorization();
    })();
    try { await authInFlight; return { connected: true }; }
    finally { authInFlight = null; }
  }
  async function getAccessToken() {
    if (accessToken && Date.now() < accessExpiresAt - 60000) return accessToken;
    if (readRefreshToken()) return refresh();
    throw new Error('ابتدا اتصال امن Google Drive را برقرار کنید.');
  }
  return { authorize, getAccessToken, signOut: async () => { clearTokens(); return { connected: false }; },
    status: () => ({ connected: !!(accessToken && Date.now() < accessExpiresAt - 60000) || !!refreshToken || fs.existsSync(tokenPath) }) };
}
module.exports = { createGoogleDriveAuth, createPkce, buildAuthorizationUrl, SCOPE };
