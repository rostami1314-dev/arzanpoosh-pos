import fs from 'node:fs';
import { transformSync } from 'esbuild';

const html = fs.readFileSync('index.html', 'utf8');
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const workflow = fs.readFileSync('.github/workflows/build-android.yml', 'utf8');
const driveBridge = fs.readFileSync('src/native-drive.js', 'utf8');
const javaPlugin = fs.readFileSync('src/android/GoogleDrivePlugin.java', 'utf8');
const backgroundBackupPlugin = fs.readFileSync('src/android/BackgroundBackupPlugin.java', 'utf8');
const backgroundBackupWorker = fs.readFileSync('src/android/LocalBackupWorker.java', 'utf8');
const backgroundBackupBridge = fs.readFileSync('src/native-background-backup.js', 'utf8');

const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
  .map(match => match[2]).filter(source => source.trim());
for (const source of inlineScripts) transformSync(source, { loader: 'js', target: 'esnext' });

const checks = [
  ['ذخیره‌سازی اصلی IndexedDB', /initializePrimaryStorage/.test(html) && /indexedDB.open\(PRIMARY_DB_NAME\)/.test(html)],
  ['نوشتن snapshot مستقل از همگام‌سازی', /function primaryPut\(serialized\)/.test(html) && /PRIMARY_RECORD_ID/.test(html) && !/SYNC_STATE_RECORD_ID/.test(html)],
  ['شماره‌گذاری فاکتور محلی و پایدار', html.includes('arzanpoosh_invoice_device_v1') && /invoicePrefix/.test(html) && /invoiceSequence/.test(html)],
  ['پشتیبان‌گیری Google Drive', /async function connectAndBackupDrive\(/.test(html) && /async function driveUploadWithToken\(/.test(html)],
  ['بازیابی Google Drive', /async function restoreFromDrive\(/.test(html) && /driveFindBackup\(/.test(html)],
  ['مجوزدهی بومی Google Drive در Android', driveBridge.includes("registerPlugin('GoogleDrive')") && driveBridge.includes('authorize()') && javaPlugin.includes('public void authorize(PluginCall call)')],
  ['حفظ شناسه نصب Android', packageJson.name === 'arzanpoosh-pos' && fs.readFileSync('capacitor.config.json','utf8').includes('"appId": "ir.arzanpoosh.store"')],
  ['دوربین، اسکنر و دستیار صوتی', ['@capacitor-mlkit/barcode-scanning','@capacitor-community/speech-recognition'].every(x => packageJson.dependencies?.[x]) && workflow.includes('CAMERA') && workflow.includes('RECORD_AUDIO')],
  ['بدون runtime یا رابط Windows و همگام‌سازی دستگاهی', !/ArzanPooshDesktopDrive|desktopOAuthSetup|runDriveSyncPrototype|driveSyncPassphrase|SYNC_STATE_RECORD_ID|ArzanPooshSyncJournal/.test(html)],
  ['بدون وابستگی یا فرمان Electron/Windows', !packageJson.devDependencies?.electron && !packageJson.devDependencies?.['electron-builder'] && !Object.keys(packageJson.scripts||{}).some(x=>x.startsWith('windows:')) && !packageJson.build],
  ['عدم کپی ماژول‌های همگام‌سازی به APK', !/sync-(journal|crypto|merge|review)|google-drive-sync/.test(workflow)],
  ['ساخت APK در workflow', workflow.includes('npx cap add android') && workflow.includes('assembleDebug') && workflow.includes('upload-artifact@v4')],
  ['ورود بیومتریک اختیاری، قفل مجدد در پس‌زمینه و صفحه PIN سفارشی', fs.existsSync('src/native-biometric.js') && fs.existsSync('src/android/BiometricAuthPlugin.java') && html.includes('ArzanPooshBiometric') && html.includes('setBiometricLoginEnabled') && html.includes('function lockAppScreen') && html.includes("document.addEventListener('visibilitychange'") && html.includes("window.addEventListener('pagehide'") && html.includes('secure-pin-pad') && html.includes('secure-pin-biometric-wide') && fs.readFileSync('src/android/MainActivity.java','utf8').includes('BiometricAuthPlugin.class') && workflow.includes('androidx.biometric:biometric:1.1.0')],
  ['Secure four-digit PIN fallback', /PBKDF2/.test(html) && /pinHash/.test(html) && /120000/.test(html)],
  ['Internal backup database globals and store references', /window\.BACKUP_DB_NAME=/.test(html) && /window\.BACKUP_STORE=/.test(html) && /indexedDB\.open\(window\.BACKUP_DB_NAME,2\)/.test(html) && /objectStoreNames\.contains\(window\.BACKUP_STORE\)/.test(html) && /createObjectStore\(window\.BACKUP_STORE,\{keyPath:'day'\}\)/.test(html)],
  ['Daily Android background archive with 30 retained', backgroundBackupPlugin.includes('PeriodicWorkRequest') && backgroundBackupPlugin.includes('1, TimeUnit.DAYS') && backgroundBackupPlugin.includes('intervalHours", 24') && backgroundBackupPlugin.includes('ExistingPeriodicWorkPolicy.UPDATE') && backgroundBackupWorker.includes('arzanpoosh-backups') && backgroundBackupWorker.includes('i = 30') && backgroundBackupBridge.includes("registerPlugin('BackgroundBackup')") && fs.readFileSync('src/android/MainActivity.java','utf8').includes('BackgroundBackupPlugin.class') && workflow.includes('work-runtime:2.10.0')],
  ['Automatic Google Drive backup after every successful local save', /scheduleDriveAutoBackup\(serialized\)/.test(html) && /driveUploadSnapshotWithToken\(token,serialized,true\)/.test(html) && /arzanpoosh_drive_backup_pending_v1/.test(html) && /addEventListener\('online'/.test(html)],
  ['Wired barcode scanner removed', !fs.existsSync('src/usb-barcode-scanner.js') && !html.includes('بارکدخوان سیمی') && !workflow.includes('usb-barcode-scanner')],
  ['صحت نحوی همه اسکریپت‌های درون صفحه', inlineScripts.length > 0]
];
let failed = 0;
for (const [label, ok] of checks) {
  console.log((ok ? 'PASS' : 'FAIL') + ': ' + label);
  if (!ok) failed++;
}
if (failed) process.exitCode = 1;
else console.log('All Android-only release checks passed.');
