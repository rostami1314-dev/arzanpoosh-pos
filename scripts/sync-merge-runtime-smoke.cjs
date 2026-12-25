'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const modulePath = path.resolve(process.argv[2] || 'src/sync-merge.js');
const source = fs.readFileSync(modulePath, 'utf8');
const rendererWindow = {};
const sandbox = { window: rendererWindow };
vm.runInNewContext(source, sandbox, { filename: modulePath, timeout: 2000 });

const api = rendererWindow.ArzanPooshSyncMerge;
assert.ok(api, 'sync-merge.js did not publish ArzanPooshSyncMerge on window');
assert.equal(typeof api.validDelta, 'function', 'validDelta is not callable in renderer context');
assert.equal(typeof api.applyDelta, 'function', 'applyDelta is not callable in renderer context');

const delta = {
  format: 'arzanpoosh-local-delta-v2',
  collections: { products: { mode: 'by-id', before: [], upsert: [{ id: 'smoke-product', name: 'runtime-test' }], deleteIds: [] } },
  rootChanges: {}, rootBefore: {}, rootBeforeMissing: [], deletedRootKeys: []
};
assert.equal(api.validDelta(delta), true, 'valid test delta was rejected');
const applied = api.applyDelta({ products: [] }, delta);
assert.equal(applied.ok, true, 'valid delta did not apply');
assert.equal(applied.state.products.length, 1, 'applied product was not present');

const conflict = api.applyDelta({ products: [{ id: 'smoke-product', name: 'local' }] }, delta);
assert.equal(conflict.ok, false, 'duplicate local ID should be rejected');
assert.equal(conflict.state.products[0].name, 'local', 'conflict modified local state');
console.log('PASS: renderer window export, validation, apply, and conflict safety:', modulePath);
