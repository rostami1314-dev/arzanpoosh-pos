const test=require('node:test');const assert=require('node:assert/strict');const{createDelta,createDeviceId,createOperationId}=require('../src/sync-journal.js');test('no change creates no journal entry',()=>{const s=JSON.stringify({products:[{id:'p1',stock:2}],sales:[]});assert.equal(createDelta(s,s),null);});test('records inserts updates and tombstones by stable id',()=>{const a=JSON.stringify({products:[{id:'p1',stock:2},{id:'p2',stock:1}],sales:[]}),b=JSON.stringify({products:[{id:'p1',stock:1},{id:'p3',stock:4}],sales:[{id:'s1',total:100}]});const d=createDelta(a,b);assert.deepEqual(d.collections.products.before,[{id:'p1',stock:2},{id:'p2',stock:1}]);assert.deepEqual(d.collections.products.upsert,[{id:'p1',stock:1},{id:'p3',stock:4}]);assert.deepEqual(d.collections.products.deleteIds,['p2']);assert.deepEqual(d.collections.sales.upsert,[{id:'s1',total:100}]);assert.equal(d.requiresConflictReview,true);});test('uses collection replacement if stable ids are missing or duplicated',()=>{const d=createDelta(JSON.stringify({cashClosings:[{day:'2026-01-01'}]}),JSON.stringify({cashClosings:[{day:'2026-01-02'}]}));assert.deepEqual(d.collections.cashClosings,{mode:'replace',beforeItems:[{day:'2026-01-01'}],items:[{day:'2026-01-02'}]});});test('records root object changes and removed keys',()=>{const d=createDelta(JSON.stringify({cash:{opening:0},settings:{pin:'x'},version:4}),JSON.stringify({cash:{opening:500},version:4}));assert.deepEqual(d.rootChanges,{cash:{opening:500}});assert.deepEqual(d.deletedRootKeys,['settings']);});test('creates unique prefixed identifiers',()=>{assert.match(createDeviceId(),/^device-/);assert.match(createOperationId(),/^op-/);});

test('falls back to replacement when IDs are duplicated within a snapshot',()=>{const before=JSON.stringify({products:[{id:'same',stock:1},{id:'same',stock:2}]}),after=JSON.stringify({products:[{id:'same',stock:3}]});const delta=createDelta(before,after);assert.equal(delta.collections.products.mode,'replace');});

test('invoice numbers are unique across device identities and sequential within one device',()=>{
 const {createInvoiceNumber}=require('../src/sync-journal.js');
 const android='device-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const windows='device-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 const firstA=createInvoiceNumber(android,[]);
 const firstB=createInvoiceNumber(windows,[]);
 assert.notEqual(firstA,firstB);
 assert.equal(firstA.length,14);
 assert.equal(firstB.length,14);
 const secondA=createInvoiceNumber(android,[{invoiceNo:firstA},{invoiceNo:firstB}]);
 assert.equal(secondA.slice(0,8),firstA.slice(0,8));
 assert.equal(Number(secondA.slice(8)),Number(firstA.slice(8))+1);
});
test('invoice numbering ignores legacy invoices and other device sequences',()=>{
 const {createInvoiceNumber}=require('../src/sync-journal.js');
 const device='device-cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const first=createInvoiceNumber(device,[{invoiceNo:'000123'},{invoiceNo:'99999999999999'}]);
 assert.equal(Number(first.slice(8)),1);
});
