'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const {createDelta}=require('../src/sync-journal.js');
const {createKeyring}=require('../src/sync-crypto.js');
const {validateEnvelope,analyzeBatch}=require('../src/sync-review.js');
const {applyDelta}=require('../src/sync-merge.js');
const {pushEntry,pullEntries}=require('../src/google-drive-sync.js');

function response(data,status=200){
 return {ok:status>=200&&status<300,status,json:async()=>data,text:async()=>''};
}
function driveMock(){
 let stored=null;
 const calls=[];
 const fetch=async(url,options={})=>{
  const u=String(url),decoded=decodeURIComponent(u.replace(/\\+/g,' ')),method=options.method||'GET';
  calls.push({url:u,method});
  if(method==='GET'&&decoded.includes('/files?')){
   if(decoded.includes("name contains"))return response({files:stored?[{id:'remote-operation-1',createdTime:'2026-12-25T00:00:00Z'}]:[]});
   if(decoded.includes("name = 'arzanpoosh-op-"))return response({files:[]});
  }
  if(method==='POST'&&decoded.includes('uploadType=multipart')){
   assert.ok(options.body.includes('"format":"arzanpoosh-encrypted-operation-v1"'));
   stored=globalThis.__arzanpooshE2eEnvelope;
   return response({id:'remote-operation-1',name:'arzanpoosh-operation.json'});
  }
  if(method==='GET'&&decoded.includes('/files/remote-operation-1?alt=media')){
   assert.ok(stored,'Drive mock must contain uploaded encrypted operation');
   return response(stored);
  }
  throw new Error('Unexpected mocked Drive request: '+method+' '+u);
 };
 fetch.calls=calls;
 fetch.setEnvelope=envelope=>{stored=envelope;};
 return fetch;
}

test('encrypted bootstrap traverses journal, crypto, Drive transport, review and guarded merge with a 5000-barcode bank',async()=>{
 const rows=(prefix,count,make)=>Array.from({length:count},(_,i)=>make(prefix+'-'+(i+1),i));
 const source={
  products:rows('android-product',22,(id,i)=>({id,name:'کالای آزمایشی '+(i+1),stock:4})),
  inventoryLots:rows('lot',14,(id,i)=>({id,productId:'android-product-1',quantity:i+1})),
  inventoryMovements:rows('movement',16,(id,i)=>({id,productId:'android-product-1',quantity:i+1,type:'in'})),
  stockUnits:rows('unit',306,(id,i)=>({id,productId:'android-product-1',barcode:String(6260000000000+i)})),
  barcodeBank:rows('barcode',5000,(id,i)=>({id,barcode:String(6270000000000+i),status:'free'})),
  sales:[{id:'sale-1',invoiceNo:'1001',total:250}],
  cash:{opening:0,day:''},
  settings:{pin:'private-source'}
 };
 const base={...source,products:[],inventoryLots:[],inventoryMovements:[],stockUnits:[],barcodeBank:[],sales:[]};
 const delta=createDelta(JSON.stringify(base),JSON.stringify(source));
 delta.bootstrap=true;
 delta.bootstrapCollections=Object.keys(source).filter(key=>Array.isArray(source[key]));
 const operation={format:'arzanpoosh-local-journal-entry-v1',operationId:'op-e2e-1',deviceId:'android-a',sequence:1,delta};

 const phrase='shared private phrase 2026!';
 const androidKeys=await createKeyring(phrase,webcrypto);
 const windowsKeys=await createKeyring(phrase,webcrypto);
 const encrypted=await androidKeys.encryptEntry(operation);
 assert.equal(JSON.stringify(encrypted).includes('کالای آزمایشی'),false);

 const fetch=driveMock();
 globalThis.__arzanpooshE2eEnvelope=encrypted;
 const uploaded=await pushEntry('test-access-token','test-sync-folder',encrypted,fetch);
 assert.equal(uploaded.uploaded,true);
 assert.equal(uploaded.duplicate,false);
 const downloaded=await pullEntries('test-access-token','test-sync-folder',fetch);
 assert.equal(downloaded.length,1);
 assert.equal(fetch.calls.filter(call=>call.method==='POST').length,1);

 const restored=await windowsKeys.decryptEntry(downloaded[0]);
 assert.equal(validateEnvelope(restored),true);
 const review=analyzeBatch([restored],'windows-b');
 assert.equal(review.received,1);
 assert.equal(review.invalidCount,0);
 assert.equal(review.reviewRequiredCount,1);

 const target={
  products:[{id:'windows-local-product',name:'کالای محلی ویندوز',stock:2}],
  inventoryLots:[],inventoryMovements:[],stockUnits:[],barcodeBank:[],sales:[],
  cash:{opening:0,day:''},settings:{pin:'different-windows-pin'}
 };
 const merged=applyDelta(target,restored.delta);
 assert.equal(merged.ok,true,JSON.stringify(merged.conflicts));
 assert.equal(merged.state.products.length,23);
 assert.equal(merged.state.inventoryLots.length,14);
 assert.equal(merged.state.inventoryMovements.length,16);
 assert.equal(merged.state.stockUnits.length,306);
 assert.equal(merged.state.barcodeBank.length,5000);
 assert.equal(merged.state.barcodeBank[0].status,'free');
 assert.equal(merged.state.barcodeBank[4999].status,'free');
 assert.equal(merged.state.sales[0].invoiceNo,'1001');
 assert.equal(merged.state.settings.pin,'different-windows-pin');
 assert.ok(fetch.calls.some(call=>call.url.includes('uploadType=multipart')));
 assert.ok(fetch.calls.some(call=>call.url.includes('alt=media')));
 delete globalThis.__arzanpooshE2eEnvelope;
});

test('same-row conflict is rejected after transport/decryption without changing local stock',async()=>{
 const base={products:[{id:'p-1',stock:5}],barcodeBank:[],sales:[],settings:{pin:'local'}};
 const changed={...base,products:[{id:'p-1',stock:4}]};
 const delta=createDelta(JSON.stringify(base),JSON.stringify(changed));
 const entry={format:'arzanpoosh-local-journal-entry-v1',operationId:'op-conflict',deviceId:'android-a',sequence:2,delta};
 const keyA=await createKeyring('shared private phrase 2026!',webcrypto);
 const keyB=await createKeyring('shared private phrase 2026!',webcrypto);
 const restored=await keyB.decryptEntry(await keyA.encryptEntry(entry));
 assert.equal(validateEnvelope(restored),true);
 const local={products:[{id:'p-1',stock:3}],barcodeBank:[],sales:[],settings:{pin:'local'}};
 const result=applyDelta(local,restored.delta);
 assert.equal(result.ok,false);
 assert.equal(result.state.products[0].stock,3);
 assert.ok(result.conflicts.some(conflict=>conflict.type==='row-changed'));
});
