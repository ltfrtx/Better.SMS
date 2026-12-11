'use strict';
const {test,after}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const M=require('../src/common/model.js'),ref=require('./synthetic-map.cjs').map();
if(!globalThis.crypto)globalThis.crypto=crypto.webcrypto;
const P=require('../src/common/pair-cloud.js'),originalFetch=globalThis.fetch;
after(()=>{globalThis.fetch=originalFetch;});
const key='a1'.repeat(32),other='b2'.repeat(32),invite='c3'.repeat(32);
const response=(status,data)=>new Response(status===204?null:JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const rejects=(p,code)=>assert.rejects(p,e=>e&&e.code===code);

test('keys are random 256-bit values; links accept only approved origins and one fragment parameter',async()=>{
 const a=P.randomKey(),b=P.randomKey();assert.match(a,/^[0-9a-f]{64}$/);assert.notEqual(a,b);
 assert.equal(await P.keyHash(key),crypto.createHash('sha256').update(Buffer.from(key,'hex')).digest('hex'));
 const link=P.pairLink(key);assert.equal(P.parseKey(link),key);assert.equal(P.parseKey('  '+key+'  '),key);
 for(const value of ['',key.toUpperCase(),`https://evil.example/real/#pair=${key}`,`https://bettersms-ipad-demo.vercel.app/real/#pair=${key}&pair=${other}`,`https://bettersms-ipad-demo.vercel.app/other/#pair=${key}`,`https://bettersms-ipad-demo.vercel.app/real/?pair=${key}`])assert.throws(()=>P.parseKey(value),e=>e.code==='BAD_PAIR');
});

test('pair requests use fixed origin, POST bodies, omitted cookies, and no key in URL',async()=>{
 const calls=[];globalThis.fetch=async(url,opt)=>{
  calls.push({url,opt,body:JSON.parse(opt.body)});
  if(url.endsWith('_read_v1'))return response(200,[]);
  if(url.endsWith('_reference_v1'))return response(200,[{revision:1,teacher_map:ref}]);
  if(url.endsWith('_enroll_v1')||url.endsWith('_redeem_v1')||url.endsWith('_rotate_v1'))return response(200,true);
  if(url.endsWith('_commit_v1'))return response(200,[{revision:1,payload:M.emptyState(),updated_at:'2026-01-01T00:00:00Z'}]);
  throw Error('unexpected');
 };
 assert.equal((await P.read(key)).revision,0);assert.deepEqual(await P.reference(key),ref);
 await P.enroll({access_token:'fictional-auth'},key);await P.redeem(invite,key);await P.rotate(key,other);await P.commit(key,0,M.emptyState());
 for(const c of calls){assert.ok(c.url.startsWith(P.ORIGIN+'/rest/v1/rpc/'));assert.doesNotMatch(c.url,new RegExp(key+'|'+invite+'|'+other));assert.equal(c.opt.method,'POST');assert.equal(c.opt.credentials,'omit');assert.equal(c.opt.redirect,'error');assert.equal(c.opt.referrerPolicy,'no-referrer');}
 const enrollment=calls.find(c=>c.url.endsWith('_enroll_v1'));assert.equal(enrollment.opt.headers.Authorization,'Bearer fictional-auth');assert.equal(enrollment.body.p_key_hash,await P.keyHash(key));assert.equal(JSON.stringify(enrollment.body).includes(key),false);
 const ordinary=calls.find(c=>c.url.endsWith('_read_v1'));assert.equal(ordinary.opt.headers.Authorization,undefined);assert.equal(ordinary.body.p_key,key);
});

test('invalid keys, malformed state, unauthorized keys and stale revisions fail safely',async()=>{
 let n=0;globalThis.fetch=async(url,opt)=>{n++;if(url.endsWith('_read_v1'))return response(403,{code:'42501'});if(url.endsWith('_redeem_v1'))return response(403,{code:'42501'});if(url.endsWith('_enroll_v1'))return response(401,{});if(url.endsWith('_commit_v1'))return response(400,{code:'P0001',message:'revision_conflict'});throw Error('unexpected');};
 await rejects(P.read('bad'),'BAD_PAIR');assert.equal(n,0);
 await rejects(P.read(key),'PAIR_INVALID');await rejects(P.redeem(invite,key),'INVALID_INVITE');await rejects(P.enroll({access_token:'expired'},key),'SESSION_EXPIRED');
 await rejects(P.commit(key,4,M.emptyState()),'CONFLICT');
 await rejects(P.commit(key,-1,M.emptyState()),'BAD_INPUT');await rejects(P.commit(key,0,{rawHtml:'no'}),'BAD_STATE');
 globalThis.fetch=async()=>response(200,[{},{}]);await rejects(P.read(key),'BAD_STATE');
 globalThis.fetch=async()=>{throw Error('offline')};await rejects(P.read(key),'NETWORK');
});
