'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const M=require('../src/common/model.js'),C=require('../src/common/cloud.js');
const ok=(value,status=200)=>new Response(status===204?null:JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
function store(initial=null){let value=initial;return {get:async()=>value,set:async v=>{value=v;},remove:async()=>{value=null;},peek:()=>value};}
test('fixed-origin auth and read omit cookies; cloud data uses only dedicated table',async()=>{
 const seen=[];global.fetch=async(url,options)=>{seen.push({url,options});if(url.endsWith('grant_type=password'))return ok({access_token:'fictional-access',refresh_token:'fictional-refresh',expires_in:3600});return ok([]);};
 const session=await C.login('demo@example.invalid','fictional-password');assert.equal(session.access_token,'fictional-access');
 const result=await C.read(session);assert.equal(result.revision,0);assert.deepEqual(result.state,M.emptyState());
 assert.equal(seen.length,2);for(const r of seen){assert.ok(r.url.startsWith(C.ORIGIN+'/'));assert.equal(r.options.credentials,'omit');assert.equal(r.options.redirect,'error');assert.equal(r.options.referrerPolicy,'no-referrer');}
 assert.match(seen[1].url,/bettersms_real_state_v1/);assert.doesNotMatch(seen[1].url,/demo_state/);
 assert.equal(seen[0].options.headers.Authorization,undefined);assert.equal(seen[1].options.headers.Authorization,'Bearer fictional-access');
});
test('malformed and multiple cloud rows are rejected',async()=>{
 const s={access_token:'fake',refresh_token:'fake',expires_at:9999999999};
 global.fetch=async()=>ok([{revision:1,payload:M.emptyState(),updated_at:'2026-10-29T00:00:00Z'},{revision:2,payload:M.emptyState(),updated_at:'2026-10-29T00:00:00Z'}]);
 await assert.rejects(C.read(s),e=>e.code==='BAD_STATE');
 global.fetch=async()=>ok([{revision:1,payload:{...M.emptyState(),rawHtml:'NO'},updated_at:'2026-10-29T00:00:00Z'}]);
 await assert.rejects(C.read(s),e=>e.code==='BAD_STATE');
});
test('stale revision is surfaced instead of retried or overwritten',async()=>{
 let calls=0;global.fetch=async()=>{calls++;return ok({code:'P0001',message:'revision_conflict'},400);};
 await assert.rejects(C.commit({access_token:'fake'},1,M.emptyState()),e=>e.code==='CONFLICT');assert.equal(calls,1);
});
test('signed-out session cannot be resurrected by an in-flight refresh',async()=>{
 let resolve;global.fetch=()=>new Promise(r=>{resolve=r;});
 const st=store({access_token:'old',refresh_token:'old-refresh',expires_at:1}),manager=C.sessionManager(st);
 const pending=manager.getValid();await new Promise(r=>setTimeout(r,0));await manager.clear();resolve(ok({access_token:'new',refresh_token:'new-refresh',expires_in:3600}));
 await assert.rejects(pending,e=>e.code==='SESSION_CHANGED');assert.equal(st.peek(),null);
});
test('expired refresh clears local session, but network failure does not',async()=>{
 const expired={access_token:'old',refresh_token:'old-refresh',expires_at:1};
 const st=store(expired),manager=C.sessionManager(st);global.fetch=async()=>ok({error:'invalid_grant'},400);
 await assert.rejects(manager.getValid(),e=>e.code==='SESSION_EXPIRED');assert.equal(st.peek(),null);
 const second=store(expired),manager2=C.sessionManager(second);global.fetch=async()=>{throw Error('offline');};
 await assert.rejects(manager2.getValid(),e=>e.code==='NETWORK');assert.deepEqual(second.peek(),expired);
});

test('automatic reference is authenticated, fixed-origin, validated and never written',async()=>{
 const map=require('./synthetic-map.cjs').map(),calls=[];const session={access_token:'fictional-access'};
 global.fetch=async(url,opts)=>{calls.push({url,opts});return ok([{revision:1,teacher_map:map}]);};
 assert.deepEqual(await C.readSubjectReference(session),map);assert.equal(calls.length,1);
 assert.match(calls[0].url,/^https:\/\/vatezubbamkrilnuuxqq\.supabase\.co\/rest\/v1\/bettersms_subject_reference_v1\?/);
 assert.equal(calls[0].opts.method,'GET');assert.equal(calls[0].opts.headers.Authorization,'Bearer fictional-access');assert.equal(calls[0].opts.body,undefined);assert.equal(calls[0].opts.credentials,'omit');
 await assert.rejects(C.readSubjectReference(null),e=>e.code==='SESSION_EXPIRED');assert.equal(calls.length,1);
 for(const bad of [[],[{revision:2,teacher_map:map}],[{revision:1,teacher_map:{}}],[{revision:1,teacher_map:map},{revision:1,teacher_map:map}]]){
  global.fetch=async()=>ok(bad);await assert.rejects(C.readSubjectReference(session),e=>e.code==='BAD_STATE');
 }
});
