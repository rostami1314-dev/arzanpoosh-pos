'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('inline sync-review fallback always returns invalidDetails for sync consumer', () => {
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  const marker = '/* Fallback داخلی برای بسته‌هایی که فایل src/sync-review.js را در WebView/Electron بارگذاری نمی‌کنند. */';
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, 'fallback marker must exist');
  const end = html.indexOf('</script>', start);
  assert.notEqual(end, -1, 'fallback script must close');
  const fallbackWindow = {};
  vm.runInNewContext(html.slice(start, end), { window: fallbackWindow });

  const review = fallbackWindow.ArzanPooshSyncReview.analyzeBatch([null], 'local');
  assert.equal(review.invalidCount, 1);
  assert.ok(Array.isArray(review.invalidDetails));
  assert.equal(review.invalidDetails.length, 1);
  assert.doesNotThrow(() => review.invalidDetails.map(item => item.operationId));
});
