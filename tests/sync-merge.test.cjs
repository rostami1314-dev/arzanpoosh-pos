'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {applyDelta}=require('../src/sync-merge.js');
const {createDelta}=require('../src/sync-journal.js');
const snapshot=(products=[],sales=[],cash={opening:0})=>JSON.stringify({products,sales,cash,settings:{pin:'local'}});
test('three-way merge accepts independent product and append-only sale inserts',()=>{
 const before=snapshot([{id:'p1',stock:3}],[]);
 const after=snapshot([{id:'p1',stock:2},{id:'p2',stock:5}],[{id:'s1',total:100}]);
 const delta=createDelta(before,after);
 const local={products:[{id:'p1',stock:3},{id:'p3',stock:8}],sales:[{id:'s2',total:200}],cash:{opening:0},settings:{pin:'local'}};
 const result=applyDelta(local,delta);
 assert.equal(result.ok,true);
 assert.deepEqual(result.state.products,[{id:'p1',stock:2},{id:'p3',stock:8},{id:'p2',stock:5}]);
 assert.deepEqual(result.state.sales,[{id:'s2',total:200},{id:'s1',total:100}]);
});
test('same-row stock changes are conflicts and leave source state untouched',()=>{
 const before=snapshot([{id:'p1',stock:3}],[]);
 const after=snapshot([{id:'p1',stock:2}],[]);
 const delta=createDelta(before,after);
 const local={products:[{id:'p1',stock:1}],sales:[],cash:{opening:0},settings:{pin:'local'}};
 const result=applyDelta(local,delta);
 assert.equal(result.ok,false);
 assert.equal(result.state.products[0].stock,1);
 assert.ok(result.conflicts.some(x=>x.type==='row-changed'));
});
test('financial append-only rows cannot be edited or deleted remotely',()=>{
 const before=snapshot([], [{id:'s1',total:100}]);
 const after=snapshot([], [{id:'s1',total:80}]);
 const delta=createDelta(before,after);
 const result=applyDelta({products:[],sales:[{id:'s1',total:100}],cash:{opening:0},settings:{pin:'local'}},delta);
 assert.equal(result.ok,false);
 assert.ok(result.conflicts.some(x=>x.type==='append-only-record-modification'));
});
test('root changes require unchanged base and settings are protected',()=>{
 const before=snapshot([],[],{opening:0});
 const after=snapshot([],[],{opening:500});
 const delta=createDelta(before,after);
 const conflict=applyDelta({products:[],sales:[],cash:{opening:100},settings:{pin:'local'}},delta);
 assert.equal(conflict.ok,false);
 const settingsDelta=createDelta(snapshot(),JSON.stringify({products:[],sales:[],cash:{opening:0},settings:{pin:'remote'}}));
 const protectedResult=applyDelta({products:[],sales:[],cash:{opening:0},settings:{pin:'local'}},settingsDelta);
 assert.equal(protectedResult.ok,false);
});
test('replace-mode arrays require exact base snapshot',()=>{
 const delta=createDelta(JSON.stringify({legacyCatalog:[{day:'a'}]}),JSON.stringify({legacyCatalog:[{day:'b'}]}));
 assert.equal(applyDelta({legacyCatalog:[{day:'a'}]},delta).ok,true);
 assert.equal(applyDelta({legacyCatalog:[{day:'c'}]},delta).ok,false);
});

test('append-only collections cannot be replaced with deleted or edited records',()=>{
 const delta=createDelta(JSON.stringify({cashClosings:[{day:'a'}]}),JSON.stringify({cashClosings:[]}));
 const result=applyDelta({cashClosings:[{day:'a'}]},delta);
 assert.equal(result.ok,false);
 assert.ok(result.conflicts.some(x=>x.type==='append-only-collection-without-stable-ids'));
});

test('bootstrap snapshots merge into a peer with unrelated local records',()=>{
 const before=JSON.stringify({products:[],sales:[],cash:{opening:0},settings:{pin:'local'}});
 const after=JSON.stringify({products:[{id:'p1',stock:2}],sales:[{id:'s1',total:50}],cash:{opening:0},settings:{pin:'local'}});
 const delta=createDelta(before,after);delta.bootstrap=true;delta.bootstrapCollections=['products','sales'];
 const empty={products:[],sales:[],cash:{opening:0},settings:{pin:'different-local-pin'}};
 const applied=applyDelta(empty,delta);
 assert.equal(applied.ok,true);
 assert.equal(applied.state.products.length,1);
 const occupied={products:[{id:'local-product',stock:1}],sales:[],cash:{opening:0},settings:{pin:'different-local-pin'}};
 const merged=applyDelta(occupied,delta);
 assert.equal(merged.ok,true);
 assert.deepEqual(merged.state.products.map(x=>x.id),['local-product','p1']);
 assert.equal(merged.state.sales[0].id,'s1');
 assert.equal(merged.state.settings.pin,'different-local-pin');
});

test('bootstrap safely merges a barcode bank into a peer with unrelated local products',()=>{
 const base={products:[],barcodeBank:[],sales:[],cash:{opening:0,day:''},settings:{pin:'source'}};
 const source={products:[{id:'android-p1',name:'بلوز'}],barcodeBank:[{id:'b1',barcode:'6260000000000',status:'free'}],sales:[],cash:{opening:0,day:''},settings:{pin:'source'}};
 const delta=createDelta(JSON.stringify(base),JSON.stringify(source));
 delta.bootstrap=true;delta.bootstrapCollections=['products','barcodeBank','sales'];
 const local={products:[{id:'windows-p1',name:'شلوار'}],barcodeBank:[],sales:[],cash:{opening:0,day:''},settings:{pin:'windows-local'}};
 const result=applyDelta(local,delta);
 assert.equal(result.ok,true);
 assert.deepEqual(result.state.products.map(x=>x.id),['windows-p1','android-p1']);
 assert.equal(result.state.barcodeBank.length,1);
 assert.equal(result.state.barcodeBank[0].barcode,'6260000000000');
 assert.equal(result.state.settings.pin,'windows-local');
});
test('bootstrap still rejects an overlapping barcode-bank identity without changing local data',()=>{
 const base={products:[],barcodeBank:[],cash:{opening:0,day:''}};
 const source={products:[],barcodeBank:[{id:'b1',barcode:'6260000000000',status:'free'}],cash:{opening:0,day:''}};
 const delta=createDelta(JSON.stringify(base),JSON.stringify(source));
 delta.bootstrap=true;delta.bootstrapCollections=['products','barcodeBank'];
 const local={products:[],barcodeBank:[{id:'b1',barcode:'6260000000000',status:'assigned'}],cash:{opening:0,day:''}};
 const result=applyDelta(local,delta);
 assert.equal(result.ok,false);
 assert.equal(result.state.barcodeBank[0].status,'assigned');
});

test('legacy bootstrap without bootstrapCollections derives guarded collections and merges safely',()=>{
 const base={products:[],barcodeBank:[],sales:[],cash:{opening:0,day:''},settings:{pin:'source'}};
 const source={products:[{id:'android-p1',name:'بلوز'}],barcodeBank:[{id:'b1',barcode:'6260000000000',status:'free'}],sales:[],cash:{opening:0,day:''},settings:{pin:'source'}};
 const delta=createDelta(JSON.stringify(base),JSON.stringify(source));
 delta.bootstrap=true;
 delete delta.bootstrapCollections;
 const local={products:[{id:'windows-p1',name:'شلوار'}],barcodeBank:[],sales:[],cash:{opening:0,day:''},settings:{pin:'windows-local'}};
 const result=applyDelta(local,delta);
 assert.equal(result.ok,true);
 assert.deepEqual(result.state.products.map(x=>x.id),['windows-p1','android-p1']);
 assert.equal(result.state.barcodeBank.length,1);
 assert.equal(result.state.barcodeBank[0].status,'free');
 assert.equal(result.state.settings.pin,'windows-local');
});
