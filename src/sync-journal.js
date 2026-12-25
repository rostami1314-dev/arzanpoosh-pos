(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.ArzanPooshSyncJournal=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 function createDelta(beforeSerialized,afterSerialized){
  if(typeof beforeSerialized!=='string'||typeof afterSerialized!=='string'||beforeSerialized===afterSerialized)return null;
  const before=JSON.parse(beforeSerialized),after=JSON.parse(afterSerialized);
  const collections={},rootChanges={},rootBefore={},rootBeforeMissing=[],deletedRootKeys=[];
  const keys=new Set([...Object.keys(before||{}),...Object.keys(after||{})]);
  for(const key of keys){
   const oldValue=before?before[key]:undefined,newValue=after?after[key]:undefined;
   if(Array.isArray(oldValue)||Array.isArray(newValue)){
    const oldRows=Array.isArray(oldValue)?oldValue:[],newRows=Array.isArray(newValue)?newValue:[];
    const hasUniqueIds=rows=>rows.every(row=>row&&typeof row==='object'&&row.id!=null)&&new Set(rows.map(row=>String(row.id))).size===rows.length;
    const unique=hasUniqueIds(oldRows)&&hasUniqueIds(newRows);
    if(!unique){
     if(!eq(oldRows,newRows))collections[key]={mode:'replace',beforeItems:oldRows,items:newRows};
     continue;
    }
    const oldMap=new Map(oldRows.map(row=>[String(row.id),row])),newMap=new Map(newRows.map(row=>[String(row.id),row]));
    const upsert=newRows.filter(row=>!oldMap.has(String(row.id))||!eq(oldMap.get(String(row.id)),row));
    const deleteIds=oldRows.filter(row=>!newMap.has(String(row.id))).map(row=>String(row.id));
    const beforeRows=[];
    for(const row of upsert){const prior=oldMap.get(String(row.id));if(prior)beforeRows.push(prior);}
    for(const id of deleteIds)beforeRows.push(oldMap.get(id));
    if(upsert.length||deleteIds.length)collections[key]={mode:'by-id',before:beforeRows,upsert,deleteIds};
   }else if(!eq(oldValue,newValue)){
    if(own(before||{},key))rootBefore[key]=oldValue;else rootBeforeMissing.push(key);
    if(newValue===undefined)deletedRootKeys.push(key);else rootChanges[key]=newValue;
   }
  }
  if(!Object.keys(collections).length&&!Object.keys(rootChanges).length&&!deletedRootKeys.length)return null;
  return {format:'arzanpoosh-local-delta-v2',collections,rootChanges,rootBefore,rootBeforeMissing,deletedRootKeys,requiresConflictReview:true};
 }
 function randomId(prefix){
  const c=typeof globalThis!=='undefined'?globalThis.crypto:null;
  const raw=c&&typeof c.randomUUID==='function'?c.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2);
  return prefix+'-'+raw;
 }
 function createInvoiceNumber(deviceId,invoices){
  const seed=String(deviceId||'').trim();
  if(!seed)throw new Error('شناسه پایدار دستگاه برای ساخت شماره فاکتور موجود نیست.');
  let hash=2166136261;
  for(let i=0;i<seed.length;i++)hash=Math.imul(hash^seed.charCodeAt(i),16777619)>>>0;
  const prefix=String((hash%99999999)+1).padStart(8,'0');
  let maxSequence=0;
  for(const sale of Array.isArray(invoices)?invoices:[]){
   const number=String(sale&&sale.invoiceNo||'');
   if(number.length!==14||!number.startsWith(prefix))continue;
   const sequence=Number(number.slice(8));
   if(Number.isSafeInteger(sequence)&&sequence>maxSequence)maxSequence=sequence;
  }
  if(maxSequence>=999999)throw new Error('ظرفیت شماره‌گذاری فاکتور این دستگاه تکمیل شده است.');
  return prefix+String(maxSequence+1).padStart(6,'0');
 }
 return {createDelta,createDeviceId:()=>randomId('device'),createOperationId:()=>randomId('op'),createInvoiceNumber};
});
