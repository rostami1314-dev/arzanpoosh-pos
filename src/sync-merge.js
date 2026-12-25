'use strict';
const APPEND_ONLY=new Set(['sales','settlements','returns','exchanges','purchases','purchaseReturns','inventoryMovements','audit','stocktakes','cashClosings','voids','expenses']);
const PROTECTED_ROOTS=new Set(['settings','appVersion','schemaVersion']);
const UNIQUE_FIELDS={sales:['invoiceNo'],purchases:['invoiceNo'],stockUnits:['barcode'],barcodeBank:['barcode'],barcodeAssignments:['barcode']};
function canonicalUnique(value,field){
 if(value==null)return '';
 const text=String(value).trim();
 if(!text||text==='قدیمی')return '';
 return field==='barcode'?text.replace(/\D/g,''):text;
}
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function validDelta(delta){
 if(!delta||delta.format!=='arzanpoosh-local-delta-v2'||!delta.collections||typeof delta.collections!=='object'||Array.isArray(delta.collections)||
    !delta.rootChanges||typeof delta.rootChanges!=='object'||Array.isArray(delta.rootChanges)||
    !delta.rootBefore||typeof delta.rootBefore!=='object'||Array.isArray(delta.rootBefore)||
    !Array.isArray(delta.rootBeforeMissing)||!Array.isArray(delta.deletedRootKeys))return false;
 if(delta.bootstrap===true&&delta.bootstrapCollections!=null&&(!Array.isArray(delta.bootstrapCollections)||delta.bootstrapCollections.some(key=>typeof key!=='string')||new Set(delta.bootstrapCollections).size!==delta.bootstrapCollections.length))return false;
 if(delta.bootstrap!=null&&typeof delta.bootstrap!=='boolean')return false;
 const rootKeys=new Set([...Object.keys(delta.rootBefore),...delta.rootBeforeMissing]);
 if(new Set(delta.rootBeforeMissing).size!==delta.rootBeforeMissing.length ||
    new Set(delta.deletedRootKeys).size!==delta.deletedRootKeys.length ||
    [...Object.keys(delta.rootChanges),...delta.deletedRootKeys].some(key=>!rootKeys.has(key)))return false;
 return Object.values(delta.collections).every(change=>{
  if(!change||typeof change!=='object')return false;
  if(change.mode==='replace')return Array.isArray(change.beforeItems)&&Array.isArray(change.items);
  if(change.mode!=='by-id'||!Array.isArray(change.before)||!Array.isArray(change.upsert)||!Array.isArray(change.deleteIds))return false;
  const beforeIds=change.before.map(row=>row&&row.id!=null?String(row.id):'');
  const upsertIds=change.upsert.map(row=>row&&row.id!=null?String(row.id):'');
  const deleteIds=change.deleteIds.map(String);
  if(beforeIds.some(x=>!x)||upsertIds.some(x=>!x) ||
     new Set(beforeIds).size!==beforeIds.length || new Set(upsertIds).size!==upsertIds.length ||
     new Set(deleteIds).size!==deleteIds.length)return false;
  const beforeSet=new Set(beforeIds),upsertSet=new Set(upsertIds),deleteSet=new Set(deleteIds);
  return [...beforeSet].every(id=>upsertSet.has(id)||deleteSet.has(id)) &&
    [...deleteSet].every(id=>beforeSet.has(id)) &&
    [...upsertSet].every(id=>!deleteSet.has(id));
 });
}
function applyDelta(currentState,delta){
 if(!currentState||typeof currentState!=='object'||!validDelta(delta))return{ok:false,state:currentState,conflicts:[{type:'invalid-delta'}]};
 const next=JSON.parse(JSON.stringify(currentState)),conflicts=[];
 if(delta.bootstrap){
  // A bootstrap may merge into a non-empty peer when each changed collection
  // has stable IDs. The normal row/unique-value checks below still reject
  // overlaps; legacy replace-mode arrays remain blocked rather than overwritten.
  // Older bootstrap journal entries did not persist bootstrapCollections.
  // Derive the guarded set from changed collections; never skip a changed collection.
  const bootstrapCollections=Array.isArray(delta.bootstrapCollections)?delta.bootstrapCollections:Object.keys(delta.collections);
  for(const key of bootstrapCollections){
   const value=currentState[key],change=delta.collections[key];
   const occupied=Array.isArray(value)?value.length>0:value!=null;
   if(occupied&&change&&change.mode!=='by-id'){
    conflicts.push({type:'bootstrap-target-not-empty',collection:key});
   }
  }
  if(conflicts.length)return{ok:false,state:currentState,conflicts};
 }
 for(const key of [...Object.keys(delta.rootBefore),...delta.rootBeforeMissing]){
  if(PROTECTED_ROOTS.has(key)){conflicts.push({type:'protected-root',key});continue;}
  const expectedMissing=delta.rootBeforeMissing.includes(key);
  if(expectedMissing?own(next,key):(!own(next,key)||!equal(next[key],delta.rootBefore[key])))
   conflicts.push({type:'root-changed',key});
 }
 for(const key of Object.keys(delta.collections)){
  const change=delta.collections[key],rows=Array.isArray(next[key])?next[key]:[];
  if(change.mode==='replace'){
   if(!equal(rows,change.beforeItems)){conflicts.push({type:'collection-changed',collection:key});continue;}
   if(APPEND_ONLY.has(key)&&!delta.bootstrap){
    conflicts.push({type:'append-only-collection-without-stable-ids',collection:key});continue;
   }
   next[key]=change.items;
   continue;
  }
  const map=new Map();
  let malformed=false;
  for(const row of rows){if(!row||row.id==null||map.has(String(row.id))){malformed=true;break;}map.set(String(row.id),row);}
  if(malformed){conflicts.push({type:'duplicate-or-invalid-local-ids',collection:key});continue;}
  let safe=true;
  const uniqueFields=UNIQUE_FIELDS[key]||[];
  for(const field of uniqueFields){
   const seen=new Map();
   // Index local unique values once. Re-scanning the full local collection for
   // every incoming barcode makes large bootstrap merges quadratic.
   const localOwners=new Map();
   for(const local of rows){
    const value=canonicalUnique(local&&local[field],field);
    if(value&&!localOwners.has(value))localOwners.set(value,local);
   }
   for(const row of change.upsert){
    const value=canonicalUnique(row&&row[field],field);if(!value)continue;
    const owner=seen.get(value);
    if(owner&&owner!==String(row.id)){conflicts.push({type:'incoming-unique-value-collision',collection:key,field,value});safe=false;break;}
    seen.set(value,String(row.id));
    const localOwner=localOwners.get(value);
    if(localOwner&&String(localOwner.id)!==String(row.id)){
     if(key==='barcodeAssignments'&&String(localOwner.unitId||'')===String(row.unitId||''))continue;
     conflicts.push({type:'unique-value-collision',collection:key,field,value});safe=false;break;
    }
   }
   if(!safe)break;
  }
  if(!safe)continue;
  const beforeMap=new Map();
  for(const row of change.before){if(!row||row.id==null||beforeMap.has(String(row.id))){malformed=true;break;}beforeMap.set(String(row.id),row);}
  if(malformed){conflicts.push({type:'invalid-base-rows',collection:key});continue;}
  if(APPEND_ONLY.has(key)&&(change.before.length||change.deleteIds.length)){
   conflicts.push({type:'append-only-record-modification',collection:key});continue;
  }
  for(const [id,base] of beforeMap){if(!map.has(id)||!equal(map.get(id),base)){safe=false;break;}}
  if(!safe){conflicts.push({type:'row-changed',collection:key});continue;}
  for(const row of change.upsert){
   if(!row||row.id==null){safe=false;break;}
   const id=String(row.id),hadBase=beforeMap.has(id);
   if(hadBase?!map.has(id):map.has(id)){safe=false;break;}
  }
  if(!safe){conflicts.push({type:'insert-or-update-collision',collection:key});continue;}
  for(const idValue of change.deleteIds){
   const id=String(idValue);
   if(!beforeMap.has(id)||!map.has(id)){safe=false;break;}
  }
  if(!safe){conflicts.push({type:'delete-collision',collection:key});continue;}
  const deleted=new Set(change.deleteIds.map(String));
  const upserts=new Map(change.upsert.map(row=>[String(row.id),row]));
  next[key]=rows.filter(row=>!deleted.has(String(row.id))).map(row=>upserts.get(String(row.id))||row);
  for(const [id,row] of upserts)if(!map.has(id))next[key].push(row);
 }
 if(conflicts.length)return{ok:false,state:currentState,conflicts};
 for(const [key,value] of Object.entries(delta.rootChanges))next[key]=value;
 for(const key of delta.deletedRootKeys)delete next[key];
 return{ok:true,state:next,conflicts:[]};
}
const syncMergeApi={validDelta,applyDelta,APPEND_ONLY:Array.from(APPEND_ONLY),PROTECTED_ROOTS:Array.from(PROTECTED_ROOTS)};
if(typeof module==='object'&&module.exports)module.exports=syncMergeApi;
const mergeRoot=typeof window!=='undefined'?window:(typeof globalThis!=='undefined'?globalThis:null);
if(mergeRoot)mergeRoot.ArzanPooshSyncMerge=syncMergeApi;
