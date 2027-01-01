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
  assert.match(html, /PRIMARY_RECORD_ID='main'/);
  assert.match(html, /function primaryPut\(serialized\)/);
  assert.doesNotMatch(html, /SYNC_STATE_RECORD_ID|syncJournalReady|ArzanPooshSyncJournal/);
  assert.match(html, /await primaryPut\(serialized\)/);
});

test('internal backup archive runs every 30 minutes and retains 28 versions', () => {
  assert.match(html, /let backupReady=false/);
  assert.match(html, /window\.backupRunPromise=window\.backupRunPromise\|\|null/);
  assert.match(html, /indexedDB\.open\(window\.BACKUP_DB_NAME,2\)/);
  assert.match(html, /objectStoreNames\.contains\(window\.BACKUP_STORE\)/);
  assert.match(html, /createObjectStore\(window\.BACKUP_STORE,\{keyPath:'day'\}\)/);
  const plugin = fs.readFileSync('src/android/BackgroundBackupPlugin.java', 'utf8');
  const worker = fs.readFileSync('src/android/LocalBackupWorker.java', 'utf8');
  assert.match(plugin, /LocalBackupWorker\.class, 30, TimeUnit\.MINUTES/);
  assert.match(plugin, /ExistingPeriodicWorkPolicy\.UPDATE/);
  assert.match(plugin, /recoverSnapshotFiles\(getContext\(\)\)/);
  assert.match(plugin, /isValidSnapshot\(File file\)/);
  assert.match(worker, /new JSONObject\(/);
  assert.match(worker, /for \(int i = 28; i < backups\.length; i\+\+\)/);
});

test('Google Drive backup is queued after every successful local save', () => {
  assert.match(html, /scheduleDriveAutoBackup\(serialized\)/);
  assert.match(html, /driveUploadSnapshotWithToken\(token,serialized,true\)/);
  assert.match(html, /arzanpoosh_drive_backup_pending_v1/);
  assert.match(html, /arzanpoosh_drive_backup_local_checksum_v1/);
  assert.match(html, /driveAutoStartupChecked/);
  assert.match(html, /addEventListener\('online'/);
});

test('duplicate barcode warnings include both records for manual review', () => {
  assert.match(html, /function findDuplicateStockBarcodes\(\)/);
  assert.match(html, /function describeDuplicateStockBarcodes\(groups\)/);
  assert.match(html, /بارکد تکراری در انبار پیدا شد/);
  assert.match(html, /کنترل سراسری پس از همگام‌سازی همه محصولات/);
});

test('automatic SSP1126 port discovery only accepts a valid protocol response', () => {
  const posBridge = fs.readFileSync('src/native-pos.js', 'utf8');
  const posPlugin = fs.readFileSync('src/android/PosConnectionPlugin.java', 'utf8');
  assert.match(posBridge, /discoverSsp1126Port/);
  assert.match(posPlugin, /public void discoverSsp1126Port/);
  assert.match(posPlugin, /runAuthorizedOperationsProbe\(host, candidate\)/);
  assert.match(posPlugin, /1197, 5000/);
  assert.match(posPlugin, /base\("390000"\)/);
  assert.doesNotMatch(posPlugin.slice(posPlugin.indexOf('public void discoverSsp1126Port'), posPlugin.indexOf('public void authorizedOperations')), /runConnectionTest/);
  assert.match(posPlugin, /full SSP1126 handshake succeeds/);
  assert.match(html, /discoverPosConnectionPort/);
  assert.match(html, /authorizedOperations\(\{host:config\.host,port:Number\(config\.port\)\}\)/);
  assert.match(html, /پورت‌های متداول/);
  assert.match(html, /تنظیمات پیشرفته/);
  assert.doesNotMatch(html, /پورت ارتباط PC-POS \(از متصدی\)/);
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

test('app version is visible below the Arzan Poosh heading and matches the Android release version', () => {
  assert.equal(pkg.version, '1.0.30');
  assert.ok(html.includes('نسخه ۱.۰.۳۰'));
  assert.ok(html.includes('نسخه ۱.۰.۳۰'));
  const brandStart = html.indexOf('<div class="app-brand-heading">');
  const titleAt = html.indexOf('<h2>ارزان‌پوش</h2>', brandStart);
  const versionAt = html.indexOf('<span id="appVersionTag"', titleAt);
  const taglineAt = html.indexOf('<small>مدیریت هوشمند فروشگاه پوشاک</small>', versionAt);
  assert.ok(brandStart >= 0 && titleAt > brandStart && versionAt > titleAt && taglineAt > versionAt);
  assert.ok(html.includes('#appVersionTag{position:static'));
  assert.ok(workflow.includes('versionCode') && workflow.includes('versionName=1.0.30'));
});


test('scheduled Android backup export uses native Downloads storage, not WebView Blob URLs', () => {
  const plugin = fs.readFileSync('src/android/BackgroundBackupPlugin.java', 'utf8');
  const nativeBridge = fs.readFileSync('src/native-background-backup.js', 'utf8');
  assert.match(plugin, /public void exportLatestBackup\(PluginCall call\)/);
  assert.match(plugin, /MediaStore\.Downloads\.EXTERNAL_CONTENT_URI/);
  assert.match(plugin, /MediaStore\.Downloads\.RELATIVE_PATH/);
  assert.match(plugin, /isValidSnapshot\(latest\)/);
  assert.match(nativeBridge, /exportLatestBackup\(\)/);
  assert.match(html, /await bridge\.exportLatestBackup\(\)/);
  assert.match(html, /result\.saved!==true/);
  assert.doesNotMatch(html, /async function downloadLatestBackgroundBackup\(\)[\s\S]{0,1300}URL\.createObjectURL/);
});

test('Android build keeps app identity, camera, microphone and Drive authorization', () => {
  const cap = fs.readFileSync('capacitor.config.json', 'utf8');
  assert.match(cap, /"appId": "ir\.arzanpoosh\.store"/);
  assert.match(workflow, /CAMERA/);
  assert.match(workflow, /RECORD_AUDIO/);
  assert.match(workflow, /android:bundle-drive/);
  assert.match(workflow, /assembleDebug/);
});


// Regression coverage for the 1.0.29 inventory refinements.
test('inventory search supports all requested fields and multi-term queries', () => {
  for (const value of ['normalizeInventorySearchText','inventoryProductMatchesQuery','product.name','product.modelName','product.model','product.category','product.color','product.size','product.brand','product.barcode','tokens.every(token=>haystack.includes(token))','جست‌وجوی سراسری']) assert.ok(html.includes(value), 'missing: '+value);
});

test('model/category label and independent model disclosure state are rendered', () => {
  assert.ok(html.includes('نام مدل کالا'));
  assert.ok(html.includes('openedStockGroups.has(modelGroupKey)'));
  assert.ok(html.includes('stock-type-model-preview'));
  assert.ok(html.includes('رنگ: '));
  assert.ok(html.includes('سایز: '));
  assert.ok(html.includes('مشخصات: '));
  assert.ok(html.includes('stock-type-model-preview'));
  assert.ok(html.includes('رنگ: '));
});

test('mobile header is compact and keeps clock and version visible', () => {
  assert.ok(html.includes('linear-gradient(112deg,#064b2c 0%,#075b35 48%,#003d25 100%)'));
  assert.ok(html.includes('border-bottom:5px solid #d9ad3e'));
  assert.ok(html.includes('grid-template-columns:minmax(0,1fr) clamp(48px,6vw,76px)'));
  assert.ok(html.includes('border-right:3px solid #d9ad3e'));
  assert.ok(html.includes('white-space:normal!important;overflow-wrap:normal!important'));
  assert.ok(html.includes('grid-template-columns:minmax(0,1fr) 43px!important'));
});

test('unbarcoded inventory has independent searchable product disclosures', () => {
  for (const value of ['stock-unbarcoded-product','unbarcoded:','inventoryProductMatchesQuery(p,q,productUnits.map(u=>u.barcode||\'\'))','openedGroups.has(groupKey)']) assert.ok(html.includes(value), 'missing: '+value);
});

test('stock accordion summaries use dark high-contrast palettes', () => {
  for (const value of ['arzanpoosh-stock-accordion-contrast','#173f32','#29365d','#70452c','color:#fff!important']) assert.ok(html.includes(value), 'missing: '+value);
});


test('invoice print uses clearer bordered sections and a reliable Android return fallback', () => {
  for (const value of [
    'border:1px solid #222;border-radius:4px;background:#fff',
    '.receipt-title{text-align:center',
    '.meta{display:grid',
    '.receipt-item{padding:5px;margin:4px 0;border:1px solid #bbb;border-radius:4px',
    '.totals{padding:5px;margin-top:5px;border:1px solid #777;border-radius:4px}',
    '.payment{padding:5px;margin-top:5px;border:1px solid #777;border-radius:4px}',
    'onclick="returnToApp()"',
    'function returnToApp(){',
    'window.opener.focus();window.close();',
    'window.history.back()',
    "window.addEventListener('afterprint'"
  ]) assert.ok(html.includes(value), 'missing: '+value);
  assert.match(html, /appReturnUrl=\$\{JSON\.stringify\(window\.location\.href\)\}/);
});


test('v1.0.22 barcode normalization regression stays reverted', () => {
  const slash = String.fromCharCode(92);
  const start = html.indexOf('function normalizeBarcode(value)');
  const end = html.indexOf('\n}', start);
  const normalize = start >= 0 && end >= 0 ? html.slice(start, end) : '';
  assert.ok(normalize.includes(".replace(/[" + slash + "s" + slash + "u200e" + slash + "u200f-]/g,'');"));
  assert.ok(!normalize.includes(".replace(/[" + slash + slash + "s" + slash + slash + "u200e" + slash + slash + "u200f-]/g,'' );"));
  assert.doesNotMatch(html, /showScannedProductDetails/);
});

test('SSP1126 purchase reports the exact protocol stage and preserves uncertain outcomes', () => {
  const posPlugin = fs.readFileSync('src/android/PosConnectionPlugin.java', 'utf8');
  for (const stage of ['connect','build_purchase_request','send_purchase_request','wait_initial_ack','wait_financial_result','send_financial_ack','wait_final_ack','completed','initial_ack_rejected']) {
    assert.ok(posPlugin.includes('"'+stage+'"'), 'missing purchase diagnostic stage: '+stage);
  }
  assert.match(posPlugin, /o\.put\("responseProc", responseProc == null \? "" : responseProc\)/);
  assert.match(posPlugin, /o\.put\("outcomeUnknown", outcomeUnknown\)/);
  assert.match(posPlugin, /if \(requestSent && !"initial_ack_rejected"\.equals\(result\.stage\)\) result\.outcomeUnknown = true/);
  assert.match(html, /const pending=db\.settings\.posPendingTransaction\|\|null/);
  assert.match(html, /diagnostic:\{stage:result\?\.stage/);
});


test('pending POS transaction can only be released after explicit no-charge confirmation and is audited', () => {
  assert.match(html, /function resolvePosPendingAsNotCharged\(\)/);
  assert.match(html, /گزارش تراکنش‌های کارت‌خوان خالی است/);
  assert.match(html, /هیچ مبلغی از حساب مشتری کسر نشده است/);
  assert.match(html, /Array\.isArray\(pending\.approved\)&&pending\.approved\.length/);
  assert.match(html, /posTransactionResolutions/);
  assert.match(html, /user_confirmed_no_charge_and_terminal_report_empty/);
  assert.match(html, /db\.settings\.posPendingTransaction=null/);
  assert.match(html, /posResolvePendingWrap/);
});


test('SSP1126 bridge preserves Capacitor rejection diagnostics and separates final response code', () => {
  const posBridge = fs.readFileSync('src/native-pos.js', 'utf8');
  const posPlugin = fs.readFileSync('src/android/PosConnectionPlugin.java', 'utf8');
  assert.match(posBridge, /capacitor_bridge_rejected/);
  assert.match(posBridge, /diagnostic.requestSent = 'unknown'/);
  assert.match(posPlugin, /call.getData\(\).opt\("amountRials"\)/);
  assert.match(posPlugin, /financialResponseCode = result.responseCode/);
  assert.match(posPlugin, /finalResponseCode = done.get\(39\)/);
  assert.match(posPlugin, /o.put\("requestSent", requestSent\)/);
  assert.match(html, /stage:error\?\.stage\|\|'capacitor_bridge_rejected'/);
  assert.match(html, /finalResponseCode:result\?\.finalResponseCode/);
});


test('SSP1126 authorized-operation inquiry is non-financial and purchase decline completes protocol ACK', () => {
  const posPlugin = fs.readFileSync('src/android/PosConnectionPlugin.java', 'utf8');
  const posBridge = fs.readFileSync('src/native-pos.js', 'utf8');
  assert.ok(posPlugin.includes('public void authorizedOperations(PluginCall call)'));
  assert.ok(posPlugin.includes('base("390000")'));
  assert.ok(posPlugin.includes('"390001"'));
  assert.ok(posPlugin.includes('posStarterPurchaseAllowed'));
  assert.ok(posBridge.includes('authorizedOperations'));
  assert.ok(html.includes('testPosAuthorizedOperations'));
  assert.ok(html.includes('استعلام مجوز عملیات (بدون پرداخت)'));
  const purchase = posPlugin.slice(posPlugin.indexOf('private static TxResult runPurchase'), posPlugin.indexOf('private static Exception protocolError'));
  assert.ok(purchase.indexOf('send_financial_ack') < purchase.indexOf('amount_mismatch'));
  assert.ok(purchase.includes('else if (!"00".equals(result.responseCode))'));
  assert.ok(purchase.includes('"declined"'));
});


test('SSP1126 authorization flags are validated before reporting purchase permission', () => {
  const posPlugin = fs.readFileSync('src/android/PosConnectionPlugin.java', 'utf8');
  assert.match(posPlugin, /flagsValid/);
  assert.match(posPlugin, /authorizationKnown/);
  assert.match(posPlugin, /invalid_authorization_flags/);
  assert.match(posPlugin, /parts\[5\]/);
  assert.match(posPlugin, /rawFlags/);
});

test('automatic POS diagnostics uses only verified non-financial network and 390000 authorization inquiry', () => {
  assert.match(html, /runPosAutomaticDiagnostics/);
  const fn = html.slice(html.indexOf('async function runPosAutomaticDiagnostics'), html.indexOf('function tab(', html.indexOf('async function runPosAutomaticDiagnostics')));
  assert.ok(fn.indexOf('testConnection') < fn.indexOf('authorizedOperations'));
  assert.doesNotMatch(fn, /ssp1126ConnectionTest|410000/);
  assert.match(fn, /financial:false/);
  assert.match(fn, /PC-starter/);
  assert.match(fn, /POS-starter/);
  assert.match(fn, /show\(report\.message,'good'\)/);
});

test('ordinary SSP1126 PC-starter purchase matches reference and DE48 is labeled POS-starter only', () => {
  const posPlugin = fs.readFileSync('src/android/PosConnectionPlugin.java', 'utf8');
  const purchase = posPlugin.slice(posPlugin.indexOf('private static TxResult runPurchase'), posPlugin.indexOf('private static Exception protocolError'));
  assert.match(purchase, /base\("000000"\)\.num\(4,/);
  assert.match(purchase, /\.str\(46, "300"\)\.str\(49, "364"\)\.str\(57, "1\.4\.3\.0"\)/);
  assert.doesNotMatch(purchase, /\.str\(24,/);
  assert.doesNotMatch(purchase, /\.str\(63,/);
  assert.match(purchase, /base\("000000"\) supplies DE25=14/);
  assert.match(html, /این پرچم در مرجع SSP1126 مربوط به خرید با شروع از کارت‌خوان \(POS-starter\) است/);
  assert.match(html, /مجوز خرید با شروع از برنامه \(PC-starter\) را تعیین نمی‌کند/);
  assert.match(html, /این آزمون مجوز PC-starter یا موفقیت پرداخت را تأیید نمی‌کند/);
});

test('Telegram publishing setup is isolated and does not store a bot token in the app', () => {
  assert.match(html, /telegram-publish-card/);
  assert.match(html, /@ARZAN_POOSH_MARIVAN/);
  assert.match(html, /function saveTelegramSettings\(\)/);
  assert.match(html, /id="telegramProductSearch"/);
  assert.match(html, /id="telegramInventoryChoices"/);
  assert.match(html, /function telegramUniqueModels\(\)/);
  assert.match(html, /function renderTelegramInventoryChoices\(\)/);
  assert.match(html, /setTelegramModelChoice\(this\.dataset\.tgId,.*telegramPublish.*this\.checked\)/);
  assert.match(html, /db\.settings\.telegramPublishing/);
  assert.match(html, /توکن ربات را اینجا وارد نکن/);
  assert.match(html, /function publishTelegramProduct\(id\)/);
  assert.match(html, /telegramAppSecret/);
  assert.match(html, /Authorization.*Bearer/);
  assert.match(html, /photoBase64/);
  assert.match(html, /adText/);
  assert.match(html, /confirm\(/);
  assert.match(html, /ارسال به کانال/);
  assert.doesNotMatch(html, /9279252762:AAHFhmt/);
});

test('product photos are compressed, previewed, persisted once per model and retained in backups', () => {
  assert.match(html, /id="pPhotoFile" type="file" accept="image\/\*"/);
  assert.match(html, /function handleProductPhoto\(input\)/);
  assert.match(html, /canvas\.toDataURL\('image\/jpeg',0\.78\)/);
  assert.match(html, /function applyCurrentProductPhoto\(modelId\)/);
  assert.match(html, /db\.productPhotos\[modelId\]=data/);
  assert.match(html, /photoKey:modelId/);
  assert.match(html, /loadProductPhoto\(p\.modelId\|\|p\.id\)/);
  assert.match(html, /function removeProductPhoto\(\)/);
});



test('Telegram APP_API_SECRET is persisted only through Android Keystore encryption', () => {
  const secretBridge = fs.readFileSync('src/native-telegram-secret.js', 'utf8');
  const secretPlugin = fs.readFileSync('src/android/TelegramSecretPlugin.java', 'utf8');
  assert.match(secretBridge, /registerPlugin\('ArzanPooshTelegramSecret'\)/);
  assert.match(secretBridge, /TelegramSecret\.save/);
  assert.match(secretPlugin, /AndroidKeyStore/);
  assert.match(secretPlugin, /AES\/GCM\/NoPadding/);
  assert.match(secretPlugin, /setRandomizedEncryptionRequired\(true\)/);
  assert.match(workflow, /android:bundle-telegram-secret/);
  assert.match(workflow, /TelegramSecretPlugin\.java/);
  assert.match(html, /native-telegram-secret\.js/);
  assert.match(html, /await window\.ArzanPooshTelegramSecret\.save\(secret\)/);
  assert.doesNotMatch(html, /localStorage\.setItem\(['"]telegramAppSecret/);
});
