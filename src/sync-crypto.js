(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.ArzanPooshSyncCrypto=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const FORMAT='arzanpoosh-encrypted-operation-v1';
 const ITERATIONS=310000;
 const DOMAIN_SALT=new TextEncoder().encode('ArzanPoosh|GoogleDriveSync|KeyDerivation|v1');
 const te=new TextEncoder(),td=new TextDecoder();
 function bytesToBase64(bytes){
  if(typeof Buffer!=='undefined')return Buffer.from(bytes).toString('base64');
  let binary='';for(let i=0;i<bytes.length;i++)binary+=String.fromCharCode(bytes[i]);return btoa(binary);
 }
 function base64ToBytes(value){
  if(typeof Buffer!=='undefined')return new Uint8Array(Buffer.from(value,'base64'));
  const binary=atob(value),out=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)out[i]=binary.charCodeAt(i);return out;
 }
 function bytesToHex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
 async function createKeyring(passphrase,cryptoImpl){
  const c=cryptoImpl||(typeof globalThis!=='undefined'?globalThis.crypto:null);
  if(!c||!c.subtle||!c.getRandomValues)throw new Error('رمزگذاری امن این دستگاه در دسترس نیست.');
  if(typeof passphrase!=='string'||passphrase.length<16)throw new Error('عبارت رمز باید دست‌کم ۱۶ نویسه داشته باشد.');
  const material=await c.subtle.importKey('raw',te.encode(passphrase.normalize('NFKC')),'PBKDF2',false,['deriveBits']);
  const bits=await c.subtle.deriveBits({name:'PBKDF2',salt:DOMAIN_SALT,iterations:ITERATIONS,hash:'SHA-256'},material,512);
  const raw=new Uint8Array(bits),aesRaw=raw.slice(0,32),hmacRaw=raw.slice(32,64);
  const aesKey=await c.subtle.importKey('raw',aesRaw,{name:'AES-GCM'},false,['encrypt','decrypt']);
  const hmacKey=await c.subtle.importKey('raw',hmacRaw,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  raw.fill(0);aesRaw.fill(0);hmacRaw.fill(0);
  return Object.freeze({
   async operationTag(operationId){
    const signature=await c.subtle.sign('HMAC',hmacKey,te.encode(String(operationId)));
    return bytesToHex(new Uint8Array(signature));
   },
   async encryptEntry(entry){
    if(!entry||typeof entry.operationId!=='string'||!entry.operationId)throw new Error('شناسه عملیات برای رمزگذاری معتبر نیست.');
    const iv=c.getRandomValues(new Uint8Array(12));
    const plain=te.encode(JSON.stringify(entry));
    const cipher=await c.subtle.encrypt({name:'AES-GCM',iv,tagLength:128},aesKey,plain);
    plain.fill(0);
    return {format:FORMAT,version:1,operationTag:await this.operationTag(entry.operationId),iv:bytesToBase64(iv),ciphertext:bytesToBase64(new Uint8Array(cipher))};
   },
   async decryptEntry(envelope){
    if(!envelope||envelope.format!==FORMAT||envelope.version!==1||
       typeof envelope.operationTag!=='string'||!/^[a-f0-9]{64}$/.test(envelope.operationTag)||
       typeof envelope.iv!=='string'||typeof envelope.ciphertext!=='string')throw new Error('قالب عملیات رمزگذاری‌شده معتبر نیست.');
    const iv=base64ToBytes(envelope.iv),cipher=base64ToBytes(envelope.ciphertext);
    if(iv.length!==12||cipher.length<17||cipher.length>12*1024*1024)throw new Error('اندازه داده رمزگذاری‌شده معتبر نیست.');
    let clear;
    try{clear=await c.subtle.decrypt({name:'AES-GCM',iv,tagLength:128},aesKey,cipher);}
    catch{throw new Error('رمز همگام‌سازی اشتباه است یا فایل در مسیر انتقال دستکاری شده است.');}
    let entry;
    try{entry=JSON.parse(td.decode(clear));}catch{throw new Error('محتوای رمزگشایی‌شده معتبر نیست.');}
    const expected=await this.operationTag(entry&&entry.operationId);
    if(expected!==envelope.operationTag)throw new Error('شناسه عملیات با اثرانگشت رمزگذاری‌شده مطابقت ندارد.');
    return entry;
   }
  });
 }
 return {FORMAT,ITERATIONS,createKeyring};
});
