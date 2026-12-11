'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../src/common/pair-manager.js');
class E extends Error{constructor(code){super(code);this.code=code;}}
const old='a1'.repeat(32),next='b2'.repeat(32);
function setup(){
 const m=new Map([['pairKeyV1',old]]),valid=new Set();let offline=false;
 const cloud={ErrorCode:E,validKey:x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x),randomKey:()=>next,read:async k=>{if(offline)throw new E('NETWORK');if(!valid.has(k))throw new E('PAIR_INVALID');return {revision:1};},enroll:async(_,k)=>{valid.add(k);},parseKey:x=>x};
 return {m,valid,p:create({get:async k=>m.get(k),set:async(k,v)=>m.set(k,v),remove:async k=>m.delete(k)},cloud),offline:v=>offline=v};
}
test('a revoked key can be replaced by authenticated migration without erasing it first',async()=>{
 const f=setup();await f.p.enroll({access_token:'fictional'});assert.equal(f.m.get('pairKeyV1'),next);assert.equal(f.valid.has(next),true);
});
test('valid or temporarily offline keys are not silently replaced',async()=>{
 const a=setup();a.valid.add(old);await assert.rejects(a.p.enroll({}),e=>e.code==='ALREADY_PAIRED');assert.equal(a.m.get('pairKeyV1'),old);
 const b=setup();b.offline(true);await assert.rejects(b.p.enroll({}),e=>e.code==='NETWORK');assert.equal(b.m.get('pairKeyV1'),old);
});
