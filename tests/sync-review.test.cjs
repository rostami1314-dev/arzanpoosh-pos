'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeBatch, validateEnvelope } = require('../src/sync-review.js');

function entry(operationId, deviceId, sequence, collections={}) {
  return {
    format: 'arzanpoosh-local-journal-entry-v1', operationId, deviceId, sequence,
    delta: { format: 'arzanpoosh-local-delta-v2', collections, rootChanges: {}, rootBefore:{}, rootBeforeMissing:[], deletedRootKeys:[] }
  };
}

test('flags all remote operations for manual review and never auto-applies', () => {
  const result = analyzeBatch([
    entry('op-1','phone',1,{sales:{mode:'by-id',before:[],upsert:[{id:'s1'}],deleteIds:[]}}),
    entry('op-2','laptop',1,{products:{mode:'by-id',before:[],upsert:[{id:'p1'}],deleteIds:[]}})
  ], 'local');
  assert.equal(result.received, 2);
  assert.equal(result.reviewRequiredCount, 2);
  assert.equal(result.criticalCount, 1);
  assert.equal(result.appliedCount, 0);
  assert.equal(result.automaticMergeAllowed, false);
});

test('ignores this device, deduplicates operation IDs and detects sequence gaps', () => {
  const result = analyzeBatch([
    entry('own','local',1),
    entry('a','phone',1),
    entry('a','phone',1),
    entry('b','phone',3)
  ], 'local');
  assert.equal(result.received, 2);
  assert.deepEqual(result.duplicateOperationIds, ['a']);
  assert.deepEqual(result.sequenceGaps, [{deviceId:'phone',from:2,to:2,count:1}]);
});

test('detects two different operations claiming the same device sequence', () => {
  const result = analyzeBatch([
    entry('a','phone',4),
    entry('b','phone',4)
  ]);
  assert.equal(result.sequenceCollisions.length, 1);
});

test('rejects malformed or legacy delta envelopes', () => {
  assert.equal(validateEnvelope(entry('a','phone',1)), true);
  assert.equal(validateEnvelope({...entry('b','phone',2),delta:{format:'arzanpoosh-local-delta-v1',collections:{},rootChanges:{},deletedRootKeys:[]}}), false);
  const result = analyzeBatch([null, {...entry('c','phone',3),sequence:0}]);
  assert.equal(result.invalidCount, 2);
});


test('reports precise reasons for malformed journal entries',()=>{
  const result=analyzeBatch([
    {...entry('bad','phone',0),format:'legacy-format'},
    {...entry('bad-delta','phone',2),delta:{format:'arzanpoosh-local-delta-v2',collections:{products:{mode:'mystery'}},rootChanges:{},rootBefore:{},rootBeforeMissing:[],deletedRootKeys:[]}}
  ]);
  assert.equal(result.invalidCount,2);
  assert.ok(result.invalidDetails.some(x=>x.reasons.includes('unsupported-entry-format')));
  assert.ok(result.invalidDetails.some(x=>x.reasons.includes('unknown-collection-mode:products')));
});
