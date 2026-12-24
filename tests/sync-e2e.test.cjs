'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const {createDelta}=require('../src/sync-journal.js');
const {createKeyring}=require('../src/sync-crypto.js');
const {validateEnvelope}=require('../src/sync-review.js');
const {applyDelta}=require('../src/sync-merge.js');

test('encrypted bootstrap operation travels through journal, crypto, validation and safe apply',async()=>{
 const source={products:[{id:'p-1',name:'شلوار',stock:4}],sales:[{id:'s-1',total:250}],cash:{opening:0,day:''},settings:{pin:'private-source'}};
 const base={products:[],sales:[],cash:{opening:0,day:''},settings:{pin:'private-source'}};
 const delta=createDelta(JSON.stringify(base),JSON.stringify(source));
 delta.bootstrap=true;delta.bootstrapCollections=['products','sales'];
 const operation={format:'arzanpoosh-local-journal-entry-v1',operationId:'op-1',deviceId:'android-a',sequence:1,delta};
 const keyA=await createKeyring('shared private phrase 2026!',webcrypto);
 const keyB=await createKeyring('shared private phrase 2026!',webcrypto);
 const encrypted=await keyA.encryptEntry(operation);
 const restored=await keyB.decryptEntry(encrypted);
 assert.equal(validateEnvelope(restored),true);
 assert.equal(JSON.stringify(encrypted).includes('شلوار'),false);
 const target={products:[],sales:[],cash:{opening:0,day:''},settings:{pin:'different-windows-pin'}};
 const merged=applyDelta(target,restored.delta);
 assert.equal(merged.ok,true);
 assert.equal(merged.state.products[0].stock,4);
 assert.equal(merged.state.sales[0].total,250);
 assert.equal(merged.state.settings.pin,'different-windows-pin');
});
