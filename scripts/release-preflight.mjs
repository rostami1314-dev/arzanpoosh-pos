import fs from 'node:fs';
import { transformSync } from 'esbuild';

const html = fs.readFileSync('index.html', 'utf8');
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const workflow = fs.readFileSync('.github/workflows/build-android.yml', 'utf8');

const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
  .map(match => match[2])
  .filter(source => source.trim());
let scriptSyntaxOk = true;
for (const source of inlineScripts) {
  try {
    transformSync(source, { loader: 'js', target: 'esnext' });
    new Function(source);
  } catch (error) {
    scriptSyntaxOk = false;
    const detail = error.errors?.[0];
    if (detail?.location) {
      const { line, column, lineText } = detail.location;
      console.error(`Inline JavaScript syntax error at line ${line}, column ${column}: ${error.message}`);
      if (lineText) console.error(lineText);
    } else console.error('Inline JavaScript syntax error:', error.message);
  }
}

const checks = [
  ['دفتر تغییرات نسخه‌بندی‌شده و صندوق بررسی مستقل', html.includes('SYNC_STATE_RECORD_ID') && html.includes('indexedDB.open(PRIMARY_DB_NAME)')],
  ['رابط انتقال آزمایشی بدون ادغام خودکار', html.includes('runDriveSyncPrototype') && html.includes('driveSyncInboxList') && html.includes('بررسی تعارض و اعمال ایمن')],
  ['رمزگذاری سرتاسری عملیات همگام‌سازی با عبارت مشترک', html.includes('ArzanPooshSyncCrypto.createKeyring') && html.includes('driveSyncPassphrase')],
  ['موتور ادغام سه‌طرفه محافظه‌کارانه', html.includes('ArzanPooshSyncMerge.applyDelta') && html.includes('sync-merge.js')],
  ['تنظیم شناسه OAuth ویندوز از داخل برنامه', html.includes('saveDriveDesktopOAuthConfig') && html.includes('desktopOAuthSetup')],

  ['ذخیره‌سازی اصلی و IndexedDB', /initializePrimaryStorage/.test(html) && /indexedDB/.test(html)],
  ['بارگذاری موتور دفتر تغییرات مستقل', html.includes('src/sync-journal.js') && html.includes('createDelta')],
  ['شماره فاکتور و جزئیات فاکتور', /invoiceNo/.test(html) && /function showInvoice\(/.test(html) && /invoice-profit/.test(html)],
  ['ابطال فاکتور با حفظ سابقه', /async function voidSale\(/.test(html) && /سابقه فاکتور حفظ خواهد شد/.test(html)],
  ['روش پرداخت پیش‌فرض کارت‌خوان', html.includes('<option value="card" selected>کارت‌خوان (ثبت دستی)</option>') || html.includes('<option value="card" selected>کارت‌خوان</option>')],
  ['مرجوعی فروش و خرید', /function scanReturnBarcode\(/.test(html) && /async function returnPurchase\(/.test(html)],
  ['اسکن دوربین فیلدهای بارکد', /async function startFieldBarcodeScan\(/.test(html) && /startFieldBarcodeScan\('pBarcode'\)/.test(html) && /startFieldBarcodeScan\('purchaseReturnBarcode'\)/.test(html)],
  ['حذف کامل ابزار طراحی و چاپ لیبل از اپ', !/id=["']labels["']/.test(html) && !/function renderLabelDesigner\(/.test(html) && !/function printLabels\(/.test(html)],
  ['پشتیبان محلی روزانه', /async function createLocalBackup\(/.test(html) && /async function initializeDailyBackup\(/.test(html)],
  ['بازیابی و پشتیبان Google Drive', /async function connectAndBackupDrive\(/.test(html) && /async function restoreFromDrive\(/.test(html)],
  ['دستیار صوتی و تشخیص فرمان طبیعی', /function voiceNaturalCommand\(/.test(html) && /async function runVoiceCommand\(/.test(html)],
  ['ثبت کالا با تأیید صوتی', /function voiceRegisterProduct\(/.test(html) && /تأیید ثبت کالا/.test(html)],
  ['سبد فروش چندقلمی و تأیید نهایی', /function voiceAppendPendingItem\(/.test(html) && /function resolvePendingVoiceSale\(/.test(html) && /تأیید فروش/.test(html)],
  ['ساعت زنده و ۲۴ ساعته', /function startLiveClock\(/.test(html) && /function timeText\(/.test(html)],
  ['بسته‌های بومی دوربین، گفتار و Drive', ['@capacitor-mlkit/barcode-scanning','@capacitor-community/speech-recognition'].every(x => JSON.stringify(packageJson.dependencies || {}).includes(x)) && typeof packageJson.scripts?.['android:bundle-drive'] === 'string'],
  ['ساخت نسخه Release با امضای امن', /BUILD_VARIANT=release/.test(workflow) && /signingConfigs\.release/.test(workflow) && /ANDROID_KEYSTORE_BASE64/.test(workflow)],
  ['صحت نحوی همه اسکریپت‌های درون صفحه', inlineScripts.length > 0 && scriptSyntaxOk],
  ['مهار سرریز افقی در کل برنامه', html.includes('html,body{width:100%;max-width:100%;min-width:0;overflow-x:hidden;overflow-x:clip}') && html.includes('main,main>section,section.active,.card,.voice-panel')],
  ['محدود ماندن ردیف‌ها و عناصر انعطاف‌پذیر در عرض صفحه', html.includes('.row>*{min-width:0;max-width:100%}') && html.includes('.grid>*,.grid3>*{min-width:0;max-width:100%}')],
  ['اسکرول افقی محدود به محفظه جدول‌ها', html.includes('.tablewrap,.table-wrap,.invoice-table-wrap,.cardex-table-wrap{') && html.includes('overflow-x:auto;overflow-y:hidden')],
  ['بانک بارکد دستی و بدون تولید خودکار', /async function importBarcodeBank\(/.test(html) && /function freeBarcodeBankEntries\(/.test(html) && /function ensureBarcodeBank\(/.test(html) && /راه‌اندازی برنامه نباید بارکد بسازد/.test(html) && !/function appendBarcodeBank\(/.test(html) && !/function barcodeBankCode\(/.test(html)],
  ['چرخه تخصیص، آزادسازی و بازنشستگی بارکد', /function assignUnitBarcode\(/.test(html) && /function releaseUnitBarcode\(/.test(html) && /function retireUnitBarcode\(/.test(html)],
  ['بازیافت فقط برای بارکد داخلی با مالکیت قطعی و مقصد بدون بارکد', html.includes("bankEntry.status!=='assigned'") && html.includes("bankEntry.unitId!==sourceUnit.id") && html.includes("Date.now()<Number(q.dueAt)") && html.includes("if(!retireUnitBarcode(targetUnit") && html.includes("sourceUnit.barcode=''") && html.includes("bankEntry.status='free'") && html.includes("assignUnitBarcode(targetUnit,code")],
  ['پاک‌سازی صف بازیافت با مالکیت نامعتبر', html.includes("q.status='cancelled'") && html.includes('واحد فروخته‌شده، سابقه مرجوعی یا مالکیت بارکد دیگر معتبر نیست') && html.includes("bankEntry.unitId!==unit.id")],
  ['حفظ بارکد همان واحد در ابطال فاکتور', html.includes('async function voidSale(') && html.includes('ابطال فروش همان واحد فیزیکی را به انبار برمی‌گرداند') && !html.includes("returnUnitBarcodeToBank(unit,'بازگشت بارکد به بانک به‌علت ابطال فاکتور")],
  ['دفتر حساب مشتری فقط بدهی برگشتی فاکتور باطل‌شده را اصلاح می‌کند', html.includes('function voidedSaleDebtReversal(') && html.includes('credit:voidedSaleDebtReversal(v,sale)')],
  ['بازگردانی امن فروش ناموفق و آزادشدن قفل ثبت', html.includes('db=JSON.parse(saleSnapshot);normalizeDB();saleProcessing=false;refresh();return;') && html.includes("ثبت فروش کامل نشد؛ اطلاعات قبلی حفظ شد")],
  ['جلوگیری از دوباره‌نویسی کلیدهای تکراری فروش', /idempotencyKey/.test(html) && /saleProcessing/.test(html)],
  ['تأیید تکمیل واقعی ذخیره IndexedDB و دفتر تغییرات محلی', /await flushPrimarySaves\(\)/.test(html) && /await primaryPut\(serialized,changeDraft\)/.test(html) && /SYNC_STATE_RECORD_ID/.test(html) && /outbox/.test(html) && /ensureSyncDeviceIdentity/.test(html)],
  ['گردش ناخالص صندوق و داشبورد خالص', /گردش صندوق باید دریافت واقعی اولیه/.test(html) && /شاخص‌های داشبورد خالص‌اند/.test(html)],
  ['نمایش صندوق و بستن صندوق از محاسبه مشترک', html.includes('const day=today(),totals=cashDayTotals(day)') && html.includes('expectedCash:opening+cashIn-cashOut,expectedCard:cardIn-cardOut')],
  ['دفتر حساب مشتری با سابقه ابطال قدیمی سازگار است', html.includes('function voidedSaleDebtReversal(') && html.includes('credit:voidedSaleDebtReversal(v,sale)')],
  ['مرجوعی اسکن‌شده بر اساس واحد و فاکتور دقیق', html.includes("(db.stockUnits||[]).find(u=>normalizeBarcode(u.barcode)===code)") && html.includes('commitScannedReturn(sale.id,unit.productId,unit.id)') && html.includes('async function commitScannedReturn(') && html.includes('await processReturn(sid,pid,unitId)') && html.includes('if(preferredUnitId&&!availableReturnUnitIds.includes(preferredUnitId))')],
  ['جستجوی انبار با همه بارکدهای واحدها', html.includes('const unitBarcodes=new Map()') && html.includes('unitBarcodes.get(p.id)') && html.includes('const scannedUnit=(db.stockUnits||[]).find(u=>normalizeBarcode(u.barcode)===normalizeBarcode(q))')],
  ['مرجوعی بدون خطای ترتیب متغیرها', html.indexOf('const returnedUnitIds=unitIdsForReturn') < html.indexOf('const unitCosts=returnedUnitIds.map')],
  ['عدم تخصیص تسویه به فاکتور باطل‌شده', /db\.sales\.filter\(x=>!x\.voided&&x\.customer===c\.name/.test(html)],
  ['خرید و ثبت گروهی بدون بارکد خودکار', /db\.stockUnits\.push\(unit\);unitIds\.push\(unit\.id\)/.test(html) && /barcode='';/.test(html) && /function saveBulkVariants\(/.test(html)],
  ['گروه‌بندی قیمت سایزها در ثبت انبار', /function saveBulkVariants\(/.test(html) && /function readBulkSizeGroups\(/.test(html) && ['Sizes','Colors','Buy','Sell'].every(suffix => [1,2,3].every(n => html.includes('id="bulkGroup'+n+suffix+'"')))],
  ['افزودن گروه سایز هم‌قیمت به فاکتور خرید', /function addPurchaseSizePriceGroup\(/.test(html) && /buyPriceGroupTarget/.test(html)],
  ['نبود تولید تصادفی بارکد', !/function makeEAN\(/.test(html) && /function makeBarcode\(\)[\s\S]{0,180}freeBarcodeBankEntries\(\)/.test(html)],
  ['انتخابگر لمسی چندانتخابی رنگ و سایز', html.includes('function initializeBulkPickers(') && html.includes('function renderBulkChoicePicker(') && html.includes('data-bulk-choice') && html.includes('renderAllBulkPickers()')],
  ['ساخت جدول ترکیب‌ها و ورود دستی رنگ و سایز', html.includes('function buildBulkVariantMatrix(') && html.includes("host.id='bulkGroup'+n+kind+'Picker'") && html.includes('data-bulk-add')],
  ['تعداد مستقل برای هر ترکیب و عدم تقسیم خودکار', html.includes('data-bulk-field="qty"') && html.includes('function readBulkMatrixRows(') && html.includes('rows[i][field]=value') && html.includes('const newRows=rows.filter(x=>!x.existingId)') && html.includes('stock:v.qty')],
  ['قیمت خرید و فروش مستقل برای هر ترکیب', html.includes('data-bulk-field="buy"') && html.includes('data-bulk-field="sell"') && html.includes('const targetQty=item.qty,buy=item.buy,sell=item.sell')],
  ['حفظ گردش انبار در ویرایش جدول', html.includes('addStockMovement(variant,delta') && html.includes("commitCriticalMutation(snapshot,'ویرایش گروه سایزی')")],
  ['ثبت گروهی با لایه بهای تمام‌شده FIFO', html.includes("addInventoryLot(p,p.stock,p.buy,'موجودی اولیه ثبت گروهی')")],
  ['همگام‌سازی تعداد واحدهای قابل فروش و بارکد با موجودی ترکیب', html.includes('syncProductUnits(variant)') && html.includes('syncProductUnits(p)') && html.includes('function syncProductUnits(')]
];

let failed = false;
for (const [name, ok] of checks) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name);
  if (!ok) failed = true;
}
if (failed) {
  console.error('Pre-release checks failed. APK build must not be published.');
  process.exit(1);
}
console.log('All ' + checks.length + ' pre-release checks passed.');
