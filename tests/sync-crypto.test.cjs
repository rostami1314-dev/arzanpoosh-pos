'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const {createKeyring,FORMAT}=require('../src/sync-crypto.js');

const sample={format:'arzanpoosh-local-journal-entry-v1',operationId:'op-abc',deviceId:'phone-a',sequence:1,
 delta:{format:'arzanpoosh-local-delta-v2',collections:{products:{mode:'by-id',before:[],upsert:[{id:'p1',stock:4}],deleteIds:[]}},rootChanges:{},rootBefore:{},rootBeforeMissing:[],deletedRootKeys:[]}};

test('encrypts journal entries without exposing operation identifiers and decrypts on paired device',async()=>{
 const a=await createKeyring('a long test phrase 2026!',webcrypto);
 const b=await createKeyring('a long test phrase 2026!',webcrypto);
 const envelope=await a.encryptEntry(sample);
 assert.equal(envelope.format,FORMAT);
 assert.equal(JSON.stringify(envelope).includes('op-abc'),false);
 assert.equal(envelope.operationTag,await b.operationTag('op-abc'));
 assert.deepEqual(await b.decryptEntry(envelope),sample);
});

test('rejects a wrong pairing phrase and tampered ciphertext',async()=>{
 const a=await createKeyring('correct test phrase 2026!',webcrypto);
 const wrong=await createKeyring('different test phrase 2026!',webcrypto);
 const envelope=await a.encryptEntry(sample);
 await assert.rejects(()=>wrong.decryptEntry(envelope),/رمز همگام‌سازی/);
 const altered={...envelope,ciphertext:envelope.ciphertext.slice(0,-4)+'AAAA'};
 await assert.rejects(()=>a.decryptEntry(altered));
});

test('requires a strong passphrase',async()=>{
 await assert.rejects(()=>createKeyring('short',webcrypto),/۱۶ نویسه/);
});
