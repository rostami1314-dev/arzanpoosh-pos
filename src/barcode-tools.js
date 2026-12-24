(function () {
'use strict';

var USB = { active: false, target: '', buffer: '', lastKeyAt: 0 };
var INTERNAL_RE = /^ARZ[A-F0-9]{8}[0-9]{7}$/;
var VALID_EAN_RE = /^[0-9]{13}$/;

function normalized(value) {
  return String(value == null ? '' : value).trim()
    .replace(/[۰-۹]/g, function (d) { return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)); })
    .replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); })
    .replace(/[\s\u200e\u200f-]/g, '').toUpperCase();
}
function isValidCode(value) {
  var code = normalized(value);
  if (INTERNAL_RE.test(code)) return true;
  if (!VALID_EAN_RE.test(code)) return false;
  var sum = 0;
  for (var i = 0; i < 12; i++) sum += Number(code[i]) * (i % 2 ? 3 : 1);
  return String((10 - sum % 10) % 10) === code[12];
}
function hashDevice(value) {
  var h = 2166136261;
  value = String(value || '');
  for (var i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}
function deviceNamespace() {
  if (typeof syncDeviceId !== 'undefined' && syncDeviceId) return hashDevice(syncDeviceId);
  if (db.settings && db.settings.barcodeNamespace) return String(db.settings.barcodeNamespace);
  var bytes = new Uint8Array(4);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
  else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  var value = Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('').toUpperCase();
  db.settings.barcodeNamespace = value;
  return value;
}
function status(message, error) {
  var el = document.getElementById('arzanBarcodeToolsStatus');
  if (el) {
    el.textContent = message;
    el.style.color = error ? '#b91c1c' : '#047857';
  }
}
function addBarcodeToolsUI() {
  var bankSummary = document.getElementById('barcodeBankSummary');
  if (bankSummary && !document.getElementById('arzanBarcodeTools')) {
    var card = document.createElement('div');
    card.id = 'arzanBarcodeTools';
    card.style.cssText = 'margin-top:12px;padding:12px;border:1px solid #c7d2fe;border-radius:12px;background:#f8faff';
    card.innerHTML =
      '<b>تولید سری بارکد اختصاصی ارزان‌پوش</b>' +
      '<p class="muted">بارکدهای Code 128 داخلی برای هر قطعه؛ هر دستگاه فضای شماره‌گذاری مستقل دارد تا در استفاده آفلاین تکراری نشوند.</p>' +
      '<label for="arzanBarcodeBatchCount">تعداد بارکد برای سری جدید</label>' +
      '<select id="arzanBarcodeBatchCount"><option value="5000">۵٬۰۰۰ عدد</option><option value="10000">۱۰٬۰۰۰ عدد</option><option value="15000">۱۵٬۰۰۰ عدد</option></select>' +
      '<div class="row"><button type="button" class="action purple" id="arzanGenerateBarcodeBatch">تولید سری بارکد</button><button type="button" class="action gray" id="arzanExportBarcodeCsv" disabled>دریافت فایل CSV</button></div>' +
      '<div class="row"><button type="button" class="action green" id="arzanPrintBarcodeBatch" disabled>چاپ / ذخیره PDF</button></div>' +
      '<div id="arzanBarcodeToolsStatus" class="muted" aria-live="polite">هنوز سری جدیدی تولید نشده است.</div>';
    bankSummary.parentElement.appendChild(card);
    var oldHint = bankSummary.parentElement.querySelector('small');
    if (oldHint) oldHint.textContent = 'بارکدهای اختصاصی را از همین بخش تولید و فایل چاپی یا CSV آن‌ها را دریافت کن. بارکدهای هر قطعه پس از اتصال، دوباره استفاده نمی‌شوند.';
    document.getElementById('arzanGenerateBarcodeBatch').addEventListener('click', generateBatch);
    document.getElementById('arzanExportBarcodeCsv').addEventListener('click', exportCsv);
    document.getElementById('arzanPrintBarcodeBatch').addEventListener('click', printBatch);
  }

  var scanButtons = Array.prototype.slice.call(document.querySelectorAll('button[onclick^="startFieldBarcodeScan("]'));
  scanButtons.forEach(function (cameraButton) {
    var match = (cameraButton.getAttribute('onclick') || '').match(/startFieldBarcodeScan\(['"]([^'"]+)['"]\)/);
    if (!match || cameraButton.parentElement.querySelector('[data-usb-target="' + match[1] + '"]')) return;
    var usb = document.createElement('button');
    usb.type = 'button';
    usb.className = 'action orange small-btn';
    usb.textContent = 'بارکدخوان سیمی';
    usb.title = 'فعال‌سازی بارکدخوان USB';
    usb.setAttribute('data-usb-target', match[1]);
    usb.addEventListener('click', function () { startUsbScan(match[1]); });
    cameraButton.insertAdjacentElement('afterend', usb);
  });

  var saleCamera = document.querySelector('button[onclick="startCamera()"]');
  if (saleCamera && !document.getElementById('arzanSaleUsbScan')) {
    var usbSale = document.createElement('button');
    usbSale.id = 'arzanSaleUsbScan';
    usbSale.type = 'button';
    usbSale.className = 'action orange';
    usbSale.textContent = 'فعال‌سازی بارکدخوان USB';
    usbSale.addEventListener('click', function () { startUsbScan('sellSearch'); });
    saleCamera.insertAdjacentElement('afterend', usbSale);
  }
}
function setUsbState(active, target) {
  USB.active = active;
  USB.target = target || '';
  USB.buffer = '';
  var input = document.getElementById(USB.target);
  if (active && input) {
    input.focus();
    input.placeholder = 'بارکدخوان USB فعال است؛ بارکد را اسکن کن';
  }
  document.querySelectorAll('[data-usb-target],#arzanSaleUsbScan').forEach(function (b) {
    b.textContent = active && b.getAttribute('data-usb-target') === USB.target ? 'بارکدخوان فعال ✓' :
      (b.id === 'arzanSaleUsbScan' && active && USB.target === 'sellSearch' ? 'بارکدخوان فعال ✓' : (b.id === 'arzanSaleUsbScan' ? 'بارکدخوان سیمی' : 'بارکدخوان سیمی'));
  });
  status(active ? 'بارکدخوان USB آماده است؛ بارکد را اسکن کن. برای پایان، دوباره دکمه را بزن.' : 'حالت بارکدخوان USB خاموش شد.');
}
function startUsbScan(target) {
  if (!target || !document.getElementById(target)) return;
  if (USB.active && USB.target === target) { setUsbState(false); return; }
  setUsbState(true, target);
}
function routeScannedCode(target, raw) {
  var code = normalized(raw);
  if (!isValidCode(code)) {
    status('کد خوانده شد اما قالب یا رقم کنترل آن معتبر نیست: ' + code, true);
    return false;
  }
  var input = document.getElementById(target);
  if (input) {
    input.value = code;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  try {
    if (target === 'sellSearch') {
      if (typeof quickAdd === 'function') quickAdd();
      if (typeof searchSell === 'function') searchSell();
    } else if (target === 'returnBarcodeScan') scanReturnBarcode();
    else if (target === 'returnSearch') findReturn();
    else if (target === 'purchaseReturnBarcode') findPurchaseForReturn();
    else if (target === 'pSearch') renderProducts();
    else if (target === 'barcodeAssignScanInput' && window.pendingBarcodeAssignProductId) {
      var pid = window.pendingBarcodeAssignProductId;
      var unitId = window.pendingBarcodeAssignUnitId || null;
      window.pendingBarcodeAssignProductId = null;
      window.pendingBarcodeAssignUnitId = null;
      assignScannedBarcodeToProduct(pid, code, unitId);
    } else if (target === 'inventoryMovementSearch') renderInventoryMovements();
    else if (target === 'productCardexSearch') renderProductCardex();
    else if (target === 'recycleBarcode') findRecycleBarcode();
    else if (target === 'exchangeProductSearch') selectExchangeScannedBarcode();
    else if (target === 'exchangeReturnBarcode') selectExchangeReturnedBarcode();
    else if (target === 'adjustSearch' && typeof renderInventoryOverview === 'function') renderInventoryOverview();
  } catch (error) {
    status('خطا در پردازش بارکد: ' + (error.message || 'خطای نامشخص'), true);
    return false;
  }
  status('بارکد ' + code + ' خوانده و به بخش انتخاب‌شده ارسال شد.');
  return true;
}
window.addEventListener('keydown', function (event) {
  if (!USB.active) return;
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.key === 'Enter' || event.key === 'Tab') {
    event.preventDefault();
    event.stopPropagation();
    var value = USB.buffer;
    var target = USB.target;
    USB.buffer = '';
    if (value) {
      var ok = routeScannedCode(target, value);
      if (ok) setUsbState(false);
    }
    return;
  }
  if (event.key === 'Escape') { event.preventDefault(); setUsbState(false); return; }
  if (event.key && event.key.length === 1 && /^[A-Za-z0-9۰-۹٠-٩-]$/.test(event.key)) {
    var now = Date.now();
    if (now - USB.lastKeyAt > 250) USB.buffer = '';
    USB.lastKeyAt = now;
    USB.buffer += event.key;
    event.preventDefault();
    event.stopPropagation();
  }
}, true);

function currentDevicePrefix() {
  return 'ARZ' + deviceNamespace();
}
async function generateBatch() {
  var button = document.getElementById('arzanGenerateBarcodeBatch');
  if (button.disabled) return;
  button.disabled = true;
  var snapshot = JSON.stringify(db);
  try {
    if (!db || !Array.isArray(db.barcodeBank)) throw new Error('بانک بارکد هنوز آماده نیست؛ برنامه را یک‌بار ببند و باز کن.');
    if (typeof syncDeviceId !== 'undefined' && !syncDeviceId) throw new Error('شناسه این دستگاه هنوز آماده نیست؛ چند لحظه بعد دوباره تلاش کن.');
    var count = Number(document.getElementById('arzanBarcodeBatchCount').value);
    if (![5000, 10000, 15000].includes(count)) throw new Error('تعداد سری معتبر نیست.');
    var prefix = currentDevicePrefix();
    var seq = Math.max(1, Number(db.settings.barcodeNextSerial) || 1);
    var used = new Set((db.barcodeBank || []).map(function (x) { return normalized(x.barcode); }));
    (db.stockUnits || []).forEach(function (x) { if (x.barcode) used.add(normalized(x.barcode)); });
    (db.products || []).forEach(function (x) { if (x.barcode) used.add(normalized(x.barcode)); });
    var batchId = typeof uid === 'function' ? uid() : String(Date.now());
    var now = Date.now();
    var created = [];
    while (created.length < count) {
      if (seq > 9999999) throw new Error('ظرفیت شماره‌گذاری این دستگاه به سقف رسیده است.');
      var code = prefix + String(seq).padStart(7, '0');
      seq++;
      if (used.has(code)) continue;
      used.add(code);
      created.push({ id: uid(), barcode: code, status: 'free', createdAt: now, source: 'تولید سری اختصاصی ارزان‌پوش', format: 'CODE128', batchId: batchId });
    }
    db.barcodeBank.push.apply(db.barcodeBank, created);
    db.settings.barcodeNextSerial = seq;
    if (!save()) throw new Error('ذخیره محلی بارکدها انجام نشد.');
    if (!await commitCriticalMutation(snapshot, 'تولید سری بارکد')) throw new Error('ذخیره نهایی سری بارکد تأیید نشد؛ نسخه قبلی حفظ شد.');
    refresh();
    window.arzanLastBarcodeBatchId = batchId;
    window.arzanLastBarcodeBatchCount = count;
    document.getElementById('arzanExportBarcodeCsv').disabled = false;
    document.getElementById('arzanPrintBarcodeBatch').disabled = false;
    status(count.toLocaleString('fa-IR') + ' بارکد یکتا تولید و در بانک ذخیره شد. اکنون فایل CSV یا نسخه چاپی را بگیر.');
  } catch (error) {
    try { db = JSON.parse(snapshot); normalizeDB(); refresh(); } catch (_) {}
    status('تولید سری انجام نشد؛ اطلاعات قبلی حفظ شد. علت: ' + (error.message || 'خطای نامشخص'), true);
  } finally {
    button.disabled = false;
  }
}
function batchRows() {
  var id = window.arzanLastBarcodeBatchId;
  if (!id) return [];
  return (db.barcodeBank || []).filter(function (x) { return x.batchId === id; })
    .sort(function (a, b) { return normalized(a.barcode).localeCompare(normalized(b.barcode)); });
}
function downloadText(name, text, mime) {
  var blob = new Blob(['\uFEFF', text], { type: mime || 'text/plain;charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
}
function exportCsv() {
  var rows = batchRows();
  if (!rows.length) return status('سری تولیدشده‌ای برای دریافت وجود ندارد.', true);
  var csv = 'barcode,format,status,batch_id\r\n' + rows.map(function (x) {
    return [x.barcode, 'CODE128', x.status, x.batchId].join(',');
  }).join('\r\n');
  downloadText('ArzanPoosh-Barcodes-' + rows.length + '.csv', csv, 'text/csv;charset=utf-8');
  status('فایل CSV شامل ' + rows.length.toLocaleString('fa-IR') + ' بارکد آماده شد.');
}
async function printBatch() {
  var rows = batchRows();
  if (!rows.length) return status('سری تولیدشده‌ای برای چاپ وجود ندارد.', true);
  if (typeof window.JsBarcode !== 'function') return status('موتور چاپ Code 128 بارگذاری نشده است؛ برنامه را به‌روزرسانی کن.', true);
  var win = window.open('', '_blank');
  if (!win) return status('پنجره چاپ مسدود شد؛ اجازه بازشدن پنجره برای برنامه را فعال کن.', true);
  win.document.open();
  win.document.write('<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>بارکدهای ارزان‌پوش</title><style>' +
    '*{box-sizing:border-box}body{margin:0;font-family:Arial,Tahoma,sans-serif;color:#111}.toolbar{position:sticky;top:0;background:#312e81;color:white;padding:10px;display:flex;gap:10px;z-index:5}.toolbar button{border:0;border-radius:7px;padding:10px 15px;font-size:14px}.sheet{width:200mm;height:287mm;margin:0 auto;display:grid;grid-template-columns:repeat(3,60mm);grid-template-rows:repeat(7,40mm);justify-content:center;align-content:center;page-break-after:always;break-after:page}.label{width:60mm;height:40mm;border:.15mm dashed #cbd5e1;display:flex;align-items:center;justify-content:center;overflow:hidden;padding:2mm}.label svg{width:55mm;height:23mm;max-width:100%;display:block}.toolbar span{align-self:center;font-size:12px}@page{size:A4;margin:5mm}@media print{.toolbar{display:none}.sheet{margin:0;page-break-after:always;break-after:page}.label{border-color:#ddd}}</style></head><body><div class="toolbar"><button onclick="window.print()">چاپ / ذخیره PDF</button><button onclick="window.close()">بستن</button><span>بارکدهای Code 128 اختصاصی ارزان‌پوش</span></div></body></html>');
  var body = win.document.body;
  var svgMarkup = [];
  status('در حال آماده‌سازی فایل چاپی؛ ' + rows.length.toLocaleString('fa-IR') + ' بارکد...');
  for (var i = 0; i < rows.length; i++) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    try {
      window.JsBarcode(svg, normalized(rows[i].barcode), {
        format: 'CODE128', lineColor: '#000000', background: '#ffffff',
        width: 1.15, height: 42, displayValue: true, font: 'Arial',
        fontSize: 10, textMargin: 2, margin: 0
      });
    } catch (error) {
      win.close();
      return status('ساخت تصویر بارکد ناموفق بود: ' + (error.message || 'خطای نامشخص'), true);
    }
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('class', 'barcode-svg');
    svgMarkup.push('<div class="label">' + svg.outerHTML + '</div>');
    if ((i + 1) % 200 === 0) {
      status('آماده‌سازی چاپ: ' + (i + 1).toLocaleString('fa-IR') + ' از ' + rows.length.toLocaleString('fa-IR'));
      await new Promise(function (resolve) { setTimeout(resolve, 0); });
    }
  }
  var html = '';
  for (var j = 0; j < svgMarkup.length; j += 21) {
    html += '<section class="sheet">' + svgMarkup.slice(j, j + 21).join('') + '</section>';
  }
  body.insertAdjacentHTML('beforeend', html);
  win.document.close();
  win.focus();
  status('فایل چاپی آماده شد. در پنجره جدید «چاپ / ذخیره PDF» را بزن و چاپگر یا Save as PDF را انتخاب کن.');
}

var originalAssignUnitBarcode = window.assignUnitBarcode;
window.assignUnitBarcode = function (unit, code, reason) {
  code = normalized(code);
  if (!INTERNAL_RE.test(code)) return originalAssignUnitBarcode(unit, code, reason);
  if (!unit) throw new Error('بارکد واحد معتبر نیست');
  var collision = (db.stockUnits || []).find(function (u) { return u.id !== unit.id && normalized(u.barcode) === code; });
  if (collision) throw new Error('این بارکد اکنون به واحد دیگری اختصاص دارد.');
  var entry = (db.barcodeBank || []).find(function (x) { return normalized(x.barcode) === code; });
  if (entry && entry.status !== 'free' && !(entry.status === 'assigned' && entry.unitId === unit.id)) throw new Error('این بارکد در بانک آزاد نیست.');
  unit.barcode = code;
  db.barcodeAssignments = db.barcodeAssignments || [];
  db.barcodeAssignments.push({ id: uid(), barcode: code, unitId: unit.id, productId: unit.productId, assignedAt: Date.now(), reason: reason || 'تخصیص بارکد داخلی' });
  if (entry) {
    entry.status = 'assigned'; entry.assignedAt = Date.now(); entry.unitId = unit.id; entry.productId = unit.productId;
  }
};
window.assignScannedBarcodeToProduct = async function (productId, rawCode, unitId) {
  var p = db.products.find(function (x) { return x.id === productId && x.active !== false; });
  if (!p) return alert('کالا پیدا نشد.');
  var code = normalized(rawCode);
  if (!isValidCode(code)) return alert('بارکد اسکن‌شده معتبر نیست؛ Code 128 ارزان‌پوش یا EAN-13 معتبر لازم است.');
  var entry = (db.barcodeBank || []).find(function (x) { return normalized(x.barcode) === code; });
  if (!entry) return alert('این بارکد در بانک ارزان‌پوش وجود ندارد؛ ابتدا سری بارکد را تولید یا وارد کن.');
  if (entry.status !== 'free') return alert('این بارکد قبلاً استفاده شده یا آزاد نیست.');
  var unit = unitId ? availableUnits(productId).find(function (x) { return x.id === unitId; }) :
    availableUnits(productId).find(function (x) { return !normalized(x.barcode); });
  if (!unit) return alert('برای این کالا واحد موجودی آزاد و بدون بارکد پیدا نشد.');
  if (normalized(unit.barcode)) return alert('این واحد قبلاً بارکد دارد.');
  var snapshot = JSON.stringify(db);
  try {
    assignUnitBarcode(unit, code, 'اسکن و اتصال از بانک');
    p.barcode = availableUnits(productId).find(function (u) { return normalized(u.barcode); })?.barcode || code;
    p.updatedAt = Date.now();
    if (!save()) { db = JSON.parse(snapshot); normalizeDB(); refresh(); return; }
    if (!await commitCriticalMutation(snapshot, 'اتصال بارکد اسکن‌شده')) return;
    window.keepBarcodePanelProductId = productId;
    refresh();
    alert('بارکد به واحد انتخاب‌شده متصل شد.');
  } catch (error) {
    db = JSON.parse(snapshot); normalizeDB(); refresh();
    alert('اتصال بارکد انجام نشد و اطلاعات قبلی حفظ شد: ' + (error.message || 'خطای نامشخص'));
  }
};
window.importBarcodeBank = async function () {
  var raw = document.getElementById('barcodeBankImport')?.value || '';
  var tokens = raw.split(/[\s,;،؛]+/).map(normalized).filter(Boolean);
  if (!tokens.length) return alert('ابتدا فهرست بارکدها را وارد کن.');
  var seen = new Set();
  var existing = new Set([].concat((db.barcodeBank || []).map(function (x) { return normalized(x.barcode); }),
    (db.stockUnits || []).map(function (x) { return normalized(x.barcode); }),
    (db.products || []).map(function (x) { return normalized(x.barcode); })).filter(Boolean));
  var invalid = [], duplicates = [];
  tokens.forEach(function (code) {
    if (!isValidCode(code)) invalid.push(code);
    else if (seen.has(code) || existing.has(code)) duplicates.push(code);
    else seen.add(code);
  });
  if (invalid.length || duplicates.length) {
    return alert('هیچ بارکدی وارد نشد تا بانک ناقص نشود.\nنامعتبر: ' + invalid.length + ' | تکراری: ' + duplicates.length);
  }
  var snapshot = JSON.stringify(db);
  try {
    seen.forEach(function (code) {
      db.barcodeBank.push({ id: uid(), barcode: code, status: 'free', createdAt: Date.now(), source: 'ورود دستی کاربر', format: INTERNAL_RE.test(code) ? 'CODE128' : 'EAN13' });
    });
    if (!save()) { db = JSON.parse(snapshot); normalizeDB(); refresh(); return; }
    if (!await commitCriticalMutation(snapshot, 'ورود بارکدهای آماده به بانک')) return;
    document.getElementById('barcodeBankImport').value = '';
    refresh();
    alert(seen.size + ' بارکد معتبر وارد بانک شد.');
  } catch (error) {
    db = JSON.parse(snapshot); normalizeDB(); refresh();
    alert('ورود بارکدها انجام نشد: ' + (error.message || 'خطای نامشخص'));
  }
};

document.addEventListener('DOMContentLoaded', function () {
  addBarcodeToolsUI();
  setTimeout(addBarcodeToolsUI, 800);
  if (window.MutationObserver && document.body) {
    var cameraButtonObserver = new MutationObserver(function () { addBarcodeToolsUI(); });
    cameraButtonObserver.observe(document.body, { childList: true, subtree: true });
  }
});
window.ArzanPooshBarcodeTools = {
  isValidCode: isValidCode,
  normalize: normalized,
  startUsbScan: startUsbScan,
  generateBatch: generateBatch
};
})();