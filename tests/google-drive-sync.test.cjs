'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ensureFolder, pushEntry, pullEntries } = require('../src/google-drive-sync.js');

function response(data, status=200) {
  return { ok: status >= 200 && status < 300, status, json: async()=>data, text: async()=>'' };
}
function mockFetch(routes) {
  const calls=[];
  const fetch=async (url, options={})=>{
    calls.push({url:String(url),options});
    const route=routes.find(r=>r.match(String(url),options));
    if(!route) throw new Error('Unexpected request: '+url);
    return route.run(String(url),options,calls);
  };
  fetch.calls=calls;
  return fetch;
}
const entry={format:'arzanpoosh-local-journal-entry-v1',operationId:'op-abc',deviceId:'device-a',sequence:1,schemaVersion:1,state:'queued-local',transportEnabled:false,requiresConflictReview:true,delta:{format:'arzanpoosh-local-delta-v1',rootChanges:{},deletedRootKeys:[],collections:{sales:{mode:'by-id',upsert:[{id:'s1'}],deleteIds:[]}}}};

test('creates a Drive folder when none exists', async()=>{
 const fetch=mockFetch([
  {match:(u,o)=>u.includes('/files?')&&(!o.method||o.method==='GET'),run:()=>response({files:[]})},
  {match:(u,o)=>u.endsWith('/files?fields=id,name')&&o.method==='POST',run:()=>response({id:'folder-1'})}
 ]);
 assert.equal(await ensureFolder('token',fetch),'folder-1');
 assert.equal(fetch.calls.length,2);
});
test('does not upload an operation already present', async()=>{
 const fetch=mockFetch([{match:(u,o)=>u.includes('/files?')&&(!o.method||o.method==='GET'),run:()=>response({files:[{id:'file-1'}]})}]);
 const result=await pushEntry('token','folder-1',entry,fetch);
 assert.equal(result.duplicate,true);
 assert.equal(result.uploaded,false);
 assert.equal(fetch.calls.length,1);
});
test('uploads a new immutable operation file', async()=>{
 const fetch=mockFetch([
  {match:(u,o)=>u.includes('/files?')&&(!o.method||o.method==='GET'),run:()=>response({files:[]})},
  {match:(u,o)=>u.includes('uploadType=multipart')&&o.method==='POST',run:()=>response({id:'file-2',name:'arzanpoosh-op-op-abc.json'})}
 ]);
 const result=await pushEntry('token','folder-1',entry,fetch);
 assert.equal(result.uploaded,true);
 assert.equal(result.fileId,'file-2');
});
test('pulls operations, validates them, and deduplicates operation IDs', async()=>{
 const fetch=mockFetch([
  {match:(u,o)=>u.includes('/files?')&&(!o.method||o.method==='GET'),run:()=>response({files:[{id:'f1',createdTime:'2026-01-01'},{id:'f2',createdTime:'2026-01-02'}]})},
  {match:u=>u.includes('/files/f1?alt=media'),run:()=>response(entry)},
  {match:u=>u.includes('/files/f2?alt=media'),run:()=>response(entry)}
 ]);
 const rows=await pullEntries('token','folder-1',fetch);
 assert.equal(rows.length,1);
 assert.equal(rows[0].operationId,'op-abc');
});
test('rejects malformed entries before upload', async()=>{
 await assert.rejects(()=>pushEntry('token','folder-1',{...entry,sequence:0},async()=>{throw new Error('must not fetch')}));
});
