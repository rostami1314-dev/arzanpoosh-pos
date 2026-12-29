'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const html = fs.readFileSync('index.html', 'utf8');
const workflow = fs.readFileSync('.github/workflows/build-android.yml', 'utf8');
const activity = fs.readFileSync('src/android/MainActivity.java', 'utf8');
const plugin = fs.readFileSync('src/android/BiometricAuthPlugin.java', 'utf8');
const bridge = fs.readFileSync('src/native-biometric.js', 'utf8');

test('biometric plugin is registered as an isolated native Capacitor plugin', () => {
  assert.match(activity, /registerPlugin\(BiometricAuthPlugin\.class\)/);
  assert.match(plugin, /@CapacitorPlugin\(name = "ArzanPooshBiometric"\)/);
  assert.match(plugin, /BiometricManager\.Authenticators\.BIOMETRIC_STRONG/);
  assert.match(plugin, /BiometricPrompt/);
  assert.match(plugin, /setNegativeButtonText\("ورود با رمز برنامه"\)/);
  assert.match(plugin, /onAuthenticationSucceeded/);
  assert.match(plugin, /onAuthenticationError/);
  assert.match(plugin, /onAuthenticationFailed/);
  assert.match(plugin, /AtomicBoolean/);
});

test('biometric bridge always degrades to PIN instead of throwing into app startup', () => {
  assert.match(bridge, /catch \(error\)/);
  assert.match(bridge, /fallback: true/);
  assert.match(html, /ArzanPooshBiometric/);
  assert.match(html, /arzanpoosh_biometric_login_enabled_v1/);
  assert.match(html, /setBiometricLoginEnabled/);
  assert.match(html, /#arzanSecureLock\.visible/);
  assert.match(html, /قفل امن و صفحه ورود مدرن/);
});

test('PIN remains PBKDF2-protected and mandatory when biometric authentication is cancelled or unavailable', () => {
  assert.match(html, /PBKDF2/);
  assert.match(html, /iterations:120000/);
  assert.match(html, /async function verifyAppPin/);
  assert.match(html, /async function checkPin/);
  assert.match(html, /function submitAppPin/);
  assert.match(html, /function lockAppScreen/);
  assert.match(html, /data-pin=/);
  assert.doesNotMatch(html, /prompt\('رمز ۴ رقمی ارزان‌پوش را وارد کنید'\)/);
  assert.match(html, /failedPinAttempts/);
  assert.match(html, /pinLockUntil/);
});

test('native biometric code and AndroidX dependency are included in Android build', () => {
  assert.match(workflow, /cp src\/android\/BiometricAuthPlugin\.java/);
  assert.match(workflow, /android:bundle-biometric/);
  assert.match(workflow, /androidx\.biometric:biometric:/);
});
