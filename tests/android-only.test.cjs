'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const html = fs.readFileSync('index.html', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const workflow = fs.readFileSync('.github/workflows/build-android.yml', 'utf8');
const bridge = fs.readFileSync('src/native-drive.js', 'utf8');
const java = fs.readFileSync('src/android/GoogleDrivePlugin.java', 'utf8');

test('local IndexedDB persistence remains independent of sync journal', () => {
  assert.match(html, /const PRIMARY_DB_NAME='arzanpoosh_primary_v1'/);
  assert.match(html, /const PRIMARY_RECORD_ID='main'/);
  assert.match(html, /function primaryPut\(serialized\)/);
  assert.doesNotMatch(html, /SYNC_STATE_RECORD_ID|syncJournalReady|ArzanPooshSyncJournal/);
  assert.match(html, /await primaryPut\(serialized\)/);
});

test('Android Google Drive backup and restore remain available', () => {
  assert.match(html, /async function connectAndBackupDrive\(/);
  assert.match(html, /async function restoreFromDrive\(/);
  assert.match(html, /arzanpoosh-backup\.json/);
  assert.match(bridge, /authorize\(\)/);
  assert.match(java, /public void authorize\(PluginCall call\)/);
});

test('invoice numbering is locally persistent and no longer depends on sync', () => {
  assert.match(html, /arzanpoosh_invoice_device_v1/);
  assert.match(html, /invoicePrefix/);
  assert.match(html, /invoiceSequence/);
  assert.doesNotMatch(html, /createInvoiceNumber|syncDeviceId/);
});

test('Windows and cross-device sync surfaces are absent', () => {
  assert.doesNotMatch(html, /ArzanPooshDesktopDrive|desktopOAuthSetup|runDriveSyncPrototype|driveSyncPassphrase|SYNC_STATE_RECORD_ID/);
  assert.equal(pkg.devDependencies.electron, undefined);
  assert.equal(pkg.devDependencies['electron-builder'], undefined);
  assert.equal(pkg.build, undefined);
  assert.equal(Object.keys(pkg.scripts).some(key => key.startsWith('windows:')), false);
});

test('Android build keeps app identity, camera, microphone and Drive authorization', () => {
  const cap = fs.readFileSync('capacitor.config.json', 'utf8');
  assert.match(cap, /"appId": "ir\.arzanpoosh\.store"/);
  assert.match(workflow, /CAMERA/);
  assert.match(workflow, /RECORD_AUDIO/);
  assert.match(workflow, /android:bundle-drive/);
  assert.match(workflow, /assembleDebug/);
});
