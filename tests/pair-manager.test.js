'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../src/common/pair-manager.js');
const keyA='a1'.repeat(32),keyB='b2'.repeat(32),keyC='c3'.repeat(32),invite='d4'.repeat(32);
class ErrorCode extends Error{constructor(code){super(code);this.code=code;}}
function fixture(){
 const map=new Map(),valid=new Set(),keys=[keyA,keyB,keyC];let offline=false,loseRotation=false;
 const store={get:async k=>map.get(k),set:async(k,v)=>map.set(k,v),remove:async k=>map.delete(k)};
 const cloud={ErrorCode,validKey:k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k),randomKey:()=>keys.shift(),parseKey:k=>{if(!cloud.validKey(k))throw new ErrorCode('BAD_PAIR');return k;},
  read:async k=>{if(offline)throw new ErrorCode('NETWORK');if(!valid.has(k))throw new ErrorCode('PAIR_INVALID');return {revision:0};},
  enroll:async(s,k)=>{if(offline)throw new ErrorCode('NETWORK');if(!s)throw new ErrorCode('SESSION_EXPIRED');valid.add(k);},
  redeem:async(i,k)=>{if(offline)throw new ErrorCode('NETWORK');if(i!==invite)throw new ErrorCode('INVALID_INVITE');valid.add(k);},
  rotate:async(old,next)=>{if(offline)throw new ErrorCode('NETWORK');if(!valid.has(old))throw new ErrorCode('PAIR_INVALID');valid.delete(old);valid.add(next);if(loseRotation){loseRotation=false;throw new ErrorCode('NETWORK');}},
  reference:async()=>({}),commit:async()=>({})};
 return {m:create(store,cloud),map,valid,setOffline:v=>offline=v,loseRotation:()=>loseRotation=true};
}
const rejects=(p,code)=>assert.rejects(p,e=>e&&e.code===code);
test('one-time enrollment and connection validate before replacing a saved key',async()=>{
 const f=fixture();await f.m.enroll({access_token:'fake'});assert.deepEqual(await f.m.status(),{paired:true});assert.equal(await f.m.key(),keyA);
 await rejects(f.m.connect(keyB),'PAIR_INVALID');assert.equal(await f.m.key(),keyA,'failed connect leaves original key');
 f.valid.add(keyB);await f.m.connect(keyB);assert.equal(await f.m.key(),keyB);await f.m.disconnect();assert.deepEqual(await f.m.status(),{paired:false});
});
test('invitation retains a pending key when offline and retries without losing it',async()=>{
 const f=fixture();f.setOffline(true);await rejects(f.m.redeem(invite),'NETWORK');assert.equal(f.map.get('pairRedeemPendingV1').key,keyA);
 f.setOffline(false);await f.m.redeem(invite);assert.equal(await f.m.key(),keyA);assert.equal(f.map.has('pairRedeemPendingV1'),false);
});
test('rotation recovers from a lost response, without orphaning data',async()=>{
 const f=fixture();await f.m.enroll({access_token:'fake'});f.loseRotation();await rejects(f.m.rotate(),'NETWORK');
 assert.deepEqual(f.map.get('pairRotationPendingV1'),{old:keyA,next:keyB});assert.equal(f.valid.has(keyA),false);assert.equal(f.valid.has(keyB),true);
 assert.deepEqual(await f.m.status(),{paired:true});assert.equal(await f.m.key(),keyB);assert.equal(f.map.has('pairRotationPendingV1'),false);
});
test('offline rotation keeps old and new until it can be reconciled',async()=>{
 const f=fixture();await f.m.enroll({access_token:'fake'});f.setOffline(true);await rejects(f.m.rotate(),'NETWORK');
 assert.deepEqual(f.map.get('pairRotationPendingV1'),{old:keyA,next:keyB});await rejects(f.m.disconnect(),'ROTATION_PENDING');
 f.setOffline(false);assert.equal(await f.m.key(),keyB);assert.equal(f.valid.has(keyA),false);
});
