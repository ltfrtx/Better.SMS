'use strict';
// A disposable, randomly generated test invitation is provisioned separately.
// Only fabricated state is touched. Never print a key or the private reference.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
if(!globalThis.crypto)globalThis.crypto=crypto.webcrypto;
const f=JSON.parse(fs.readFileSync('/home/user/bettersms-repair/qa-pair-live.json','utf8'));
const P=require('../src/common/pair-cloud.js'),M=require('../src/common/model.js');
(async()=>{
 const invalid='70'.repeat(32);
 await assert.rejects(P.read(invalid),e=>e.code==='PAIR_INVALID');
 await assert.rejects(P.reference(invalid),e=>e.code==='PAIR_INVALID');
 await P.redeem(f.invite,f.old);await P.redeem(f.invite,f.old);
 const empty=await P.read(f.old);assert.equal(empty.revision,0);
 const state=M.emptyState();state.profile.mathGroup='Gp5';const first=await P.commit(f.old,0,state);assert.equal(first.revision,1);
 await assert.rejects(P.commit(f.old,0,M.emptyState()),e=>e.code==='CONFLICT');
 await P.rotate(f.old,f.new);await assert.rejects(P.read(f.old),e=>e.code==='PAIR_INVALID');
 const after=await P.read(f.new);assert.equal(after.revision,1);assert.equal(after.state.profile.mathGroup,'Gp5');
 for(const table of ['bettersms_pair_keys_v1','bettersms_pair_invites_v1','bettersms_real_state_v1','bettersms_subject_reference_v1']){
  const r=await fetch(P.ORIGIN+'/rest/v1/'+table+'?select=*',{headers:{apikey:'sb_publishable_61erlRoTyZGr8auosseMPw_PfCbrsbR'},cache:'no-store'});assert.ok(r.status===401||r.status===403,table+' unexpectedly accessible');
 }
 console.log('Live PostgREST fictional disposable space: invite retry, empty state, CAS, rotation, old-key denial and anonymous direct-table denial PASS');
})().catch(e=>{console.error(e);process.exit(1);});
