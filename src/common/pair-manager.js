/* Shared web / Chrome storage adapter for private paired-device credentials. */
(function attachPairManager(root){
 'use strict';
 const P=root.BSMSPairCloud||(typeof require==='function'?require('./pair-cloud.js'):null);
 const N=Object.freeze({key:'pairKeyV1',enroll:'pairEnrollPendingV1',redeem:'pairRedeemPendingV1',rotation:'pairRotationPendingV1'});
 function create(store,cloud=P){
  if(!store||!cloud)throw Error('pair manager unavailable');
  const error=code=>new cloud.ErrorCode(code);
  async function get(name){try{return await store.get(name);}catch(_){throw error('STORAGE');}}
  async function put(name,value){try{await store.set(name,value);}catch(_){throw error('STORAGE');}}
  async function remove(name){try{await store.remove(name);}catch(_){throw error('STORAGE');}}
  async function storedKey(){const k=await get(N.key);return cloud.validKey(k)?k:null;}
  async function finishRotation(p){await put(N.key,p.next);await remove(N.rotation);return p.next;}
  // Preserve both keys locally until the server outcome is known. If a response
  // is lost, retry or inspect the new key instead of orphaning the user's data.
  async function recoverRotation(){
   const p=await get(N.rotation);if(!p)return null;
   if(!p||!cloud.validKey(p.old)||!cloud.validKey(p.next)||p.old===p.next)throw error('STORAGE');
   try{await cloud.read(p.next);return await finishRotation(p);}catch(e){if(!e||e.code!=='PAIR_INVALID')throw e;}
   try{await cloud.rotate(p.old,p.next);return await finishRotation(p);}
   catch(e){
    if(e&&e.code==='PAIR_INVALID'){
     try{await cloud.read(p.next);return await finishRotation(p);}catch(nextError){if(nextError&&nextError.code==='PAIR_INVALID')throw e;throw nextError;}
    }
    throw e;
   }
  }
  async function key(){await recoverRotation();const k=await storedKey();if(!k)throw error('PAIR_REQUIRED');return k;}
  async function status(){await recoverRotation();return {paired:!!(await storedKey())};}
  async function connect(input){
   await recoverRotation();const candidate=cloud.parseKey(input);await cloud.read(candidate);await put(N.key,candidate);
   await remove(N.enroll);await remove(N.redeem);return true;
  }
  async function ensureUnpairedOrRevoked(){
   const previous=await storedKey();if(!previous)return;
   try{await cloud.read(previous);}catch(e){if(e&&e.code==='PAIR_INVALID')return;throw e;}
   throw error('ALREADY_PAIRED');
  }
  async function enroll(session){
   await recoverRotation();await ensureUnpairedOrRevoked();
   let candidate=await get(N.enroll);if(!cloud.validKey(candidate)){candidate=cloud.randomKey();await put(N.enroll,candidate);}
   await cloud.enroll(session,candidate);await cloud.read(candidate);await put(N.key,candidate);await remove(N.enroll);return true;
  }
  async function redeem(invite){
   await recoverRotation();await ensureUnpairedOrRevoked();if(!cloud.validKey(invite))throw error('INVALID_INVITE');
   let pending=await get(N.redeem);
   if(!pending||pending.invite!==invite||!cloud.validKey(pending.key)){pending={invite,key:cloud.randomKey()};await put(N.redeem,pending);}
   try{await cloud.redeem(invite,pending.key);await cloud.read(pending.key);await put(N.key,pending.key);await remove(N.redeem);return true;}
   catch(e){if(e&&e.code==='INVALID_INVITE')await remove(N.redeem);throw e;}
  }
  async function pendingInvite(){const p=await get(N.redeem);return p&&cloud.validKey(p.invite)&&cloud.validKey(p.key)?p.invite:null;}
  async function disconnect(){if(await get(N.rotation))throw error('ROTATION_PENDING');await remove(N.key);await remove(N.enroll);await remove(N.redeem);}
  async function rotate(){
   const old=await key(),next=cloud.randomKey();await put(N.rotation,{old,next});
   return recoverRotation();
  }
  return Object.freeze({status,key,connect,enroll,redeem,pendingInvite,disconnect,rotate,recoverRotation,
   read:async()=>cloud.read(await key()),reference:async()=>cloud.reference(await key()),commit:async(expected,state)=>cloud.commit(await key(),expected,state)});
 }
 const api=Object.freeze({create});root.BSMSPairManager=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(globalThis);
