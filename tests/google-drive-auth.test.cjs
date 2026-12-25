'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPkce, buildAuthorizationUrl, SCOPE } = require('../desktop/google-drive-auth.cjs');

test('PKCE verifier and challenge are URL-safe and independent', () => {
  const a = createPkce();
  const b = createPkce();
  assert.match(a.verifier, /^[A-Za-z0-9_-]+$/);
  assert.match(a.challenge, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(a.verifier, b.verifier);
  assert.notEqual(a.challenge, a.verifier);
});

test('authorization URL requests loopback code flow with PKCE and drive.file only', () => {
  const url = new URL(buildAuthorizationUrl({
    clientId: 'test-client.apps.googleusercontent.com',
    redirectUri: 'http://127.0.0.1:49152/oauth2callback',
    state: 'random-state',
    challenge: 'pkce-challenge'
  }));
  assert.equal(url.origin, 'https://accounts.google.com');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:49152/oauth2callback');
  assert.equal(url.searchParams.get('state'), 'random-state');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('code_challenge'), 'pkce-challenge');
  assert.equal(url.searchParams.get('scope'), SCOPE);
  assert.equal(url.searchParams.get('scope').includes('drive'), true);
  assert.equal(url.searchParams.get('scope').includes('drive.readonly'), false);
});

test('desktop installed-app OAuth configuration is public-client PKCE and does not request a client secret', () => {
  const fs = require('node:fs');
  const main = fs.readFileSync(require.resolve('../desktop/main.cjs'), 'utf8');
  const renderer = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  assert.match(main, /Installed desktop OAuth is a public client: PKCE protects the code exchange/);
  assert.ok(main.includes('JSON.stringify({ clientId: value }, null, 2)'));
  assert.doesNotMatch(main, /if \(!secret\) throw new Error/);
  assert.match(renderer, /saveDriveDesktopOAuthConfig/);
  assert.doesNotMatch(renderer, /driveDesktopClientSecret/);
});

test('visible app version is aligned with the release package version', () => {
  const fs = require('node:fs');
  const pkg = JSON.parse(fs.readFileSync(require.resolve('../package.json'), 'utf8'));
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  assert.equal(pkg.version, '1.0.6');
  assert.match(html, /id="appVersionTag"[^>]*>نسخه ۱\.۰\.۶<\/span>/);
});
