'use strict';
// PGlite security tests. All identities, keys and state here are fictional.
const {PGlite}=require('@electric-sql/pglite'),crypto=require('node:crypto'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const M=require('../src/common/model.js'),fakeRef=require('./synthetic-map.cjs').map();
const sql=n=>fs.readFileSync(path.join(__dirname,'../sql',n),'utf8');
const digest=k=>crypto.createHash('sha256').update(Buffer.from(k,'hex')).digest('hex');
async function mustFail(fn,code){let error;try{await fn();}catch(e){error=e;}assert.ok(error,'expected operation to fail');if(code)assert.equal(error.code,code);}
(async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
    grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;`);
  await db.exec(sql('001_real_state.sql'));await db.exec(sql('003_real_validator_hardening.sql'));
  await db.exec(sql('005_subject_reference_template.sql').replace('__PRIVATE_REFERENCE_BASE64__',Buffer.from(JSON.stringify(fakeRef)).toString('base64')));
  await db.exec(sql('007_pairing.sql'));
  const ownerA='b6214816-19a4-4636-a453-11ce6caa3811',ownerB='bdbe5afc-626b-479a-823a-3f1b954f8c2a';
  const keyA='1a'.repeat(32),keyB='2b'.repeat(32),wrong='3c'.repeat(32),invite='4d'.repeat(32),keyNew='5e'.repeat(32),rotated='6f'.repeat(32),other='70'.repeat(32);
  await db.query('insert into auth.users(id) values($1::uuid),($2::uuid)',[ownerA,ownerB]);
  await db.query("insert into public.bettersms_pair_invites_v1(invite_hash,expires_at) values($1,clock_timestamp()+interval '1 hour')",[digest(invite)]);
  for(const table of ['bettersms_pair_keys_v1','bettersms_pair_invites_v1','bettersms_real_state_v1','bettersms_subject_reference_v1']){
   const r=await db.query(`select has_table_privilege('anon','public.${table}','SELECT') as sel, (select relrowsecurity from pg_class where oid='public.${table}'::regclass) as rls`);
   assert.deepEqual(r.rows[0],{sel:false,rls:true},table+' must deny anonymous SELECT');
  }
  assert.equal((await db.query("select has_function_privilege('anon','public.bettersms_pair_owner_v1(text)','EXECUTE') as ok")).rows[0].ok,false);
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:ownerA,role:'authenticated'})]);await db.exec('set role authenticated');
  const state=M.emptyState();state.profile.mathGroup='Gp5';
  const legacy=await db.query('select * from public.bettersms_real_commit_v1(0,$1::jsonb)',[JSON.stringify(state)]);assert.equal(Number(legacy.rows[0].revision),1);
  assert.equal((await db.query('select public.bettersms_pair_enroll_v1($1) as ok',[digest(keyA)])).rows[0].ok,true);
  assert.equal((await db.query('select public.bettersms_pair_enroll_v1($1) as ok',[digest(keyA)])).rows[0].ok,true,'enrollment retries idempotently');
  await db.exec('reset role');await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:ownerB,role:'authenticated'})]);await db.exec('set role authenticated');
  const stateB=M.emptyState();stateB.profile.mathGroup='Gp2';await db.query('select * from public.bettersms_real_commit_v1(0,$1::jsonb)',[JSON.stringify(stateB)]);
  await db.query('select public.bettersms_pair_enroll_v1($1)',[digest(keyB)]);
  await mustFail(()=>db.query('select public.bettersms_pair_enroll_v1($1)',[digest(keyA)]),'22023');
  await db.exec('reset role');await db.query("select set_config('request.jwt.claims','{}',false)");await db.exec('set role anon');
  for(const name of ['bettersms_pair_keys_v1','bettersms_pair_invites_v1','bettersms_real_state_v1','bettersms_subject_reference_v1'])await mustFail(()=>db.query('select * from public.'+name),'42501');
  await mustFail(()=>db.query('select public.bettersms_pair_owner_v1($1)',[keyA]),'42501');
  await mustFail(()=>db.query('select * from public.bettersms_pair_read_v1($1)',[wrong]),'42501');
  await mustFail(()=>db.query('select * from public.bettersms_pair_reference_v1($1)',[wrong]),'42501');
  await mustFail(()=>db.query('select * from public.bettersms_pair_commit_v1($1,0,$2::jsonb)',[wrong,JSON.stringify(M.emptyState())]),'42501');
  const a=await db.query('select * from public.bettersms_pair_read_v1($1)',[keyA]),b=await db.query('select * from public.bettersms_pair_read_v1($1)',[keyB]);
  assert.equal(a.rows[0].payload.profile.mathGroup,'Gp5');assert.equal(b.rows[0].payload.profile.mathGroup,'Gp2');
  const ref=await db.query('select * from public.bettersms_pair_reference_v1($1)',[keyA]);assert.deepEqual(ref.rows[0].teacher_map,fakeRef);
  const changed=M.clone(state);changed.profile.x1='PHY';const saved=await db.query('select * from public.bettersms_pair_commit_v1($1,1,$2::jsonb)',[keyA,JSON.stringify(changed)]);assert.equal(Number(saved.rows[0].revision),2);
  await mustFail(()=>db.query('select * from public.bettersms_pair_commit_v1($1,1,$2::jsonb)',[keyA,JSON.stringify(state)]),'P0001');
  await mustFail(()=>db.query('select * from public.bettersms_pair_commit_v1($1,2,$2::jsonb)',[keyA,JSON.stringify({rawHtml:'should never be accepted'})]),'22023');
  await mustFail(()=>db.query('select public.bettersms_pair_redeem_v1($1,$2)',[wrong,digest(other)]),'42501');
  assert.equal((await db.query('select public.bettersms_pair_redeem_v1($1,$2) as ok',[invite,digest(keyNew)])).rows[0].ok,true);
  assert.equal((await db.query('select public.bettersms_pair_redeem_v1($1,$2) as ok',[invite,digest(keyNew)])).rows[0].ok,true,'redemption retries idempotently');
  await mustFail(()=>db.query('select public.bettersms_pair_redeem_v1($1,$2)',[invite,digest(other)]),'42501');
  assert.equal((await db.query('select * from public.bettersms_pair_read_v1($1)',[keyNew])).rows.length,0,'new space begins empty');
  assert.equal((await db.query('select * from public.bettersms_pair_reference_v1($1)',[keyNew])).rows.length,1);
  await db.query('select * from public.bettersms_pair_commit_v1($1,0,$2::jsonb)',[keyNew,JSON.stringify(M.emptyState())]);
  assert.equal((await db.query('select public.bettersms_pair_rotate_v1($1,$2) as ok',[keyNew,digest(rotated)])).rows[0].ok,true);
  await mustFail(()=>db.query('select * from public.bettersms_pair_read_v1($1)',[keyNew]),'42501');
  assert.equal(Number((await db.query('select * from public.bettersms_pair_read_v1($1)',[rotated])).rows[0].revision),1);
  await mustFail(()=>db.query('select public.bettersms_pair_rotate_v1($1,$2)',[keyA,digest(keyB)]),'22023');
  assert.equal((await db.query('select * from public.bettersms_pair_read_v1($1)',[keyA])).rows[0].payload.profile.x1,'PHY','failed rotation preserves original key');
  await db.exec('reset role');await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:ownerA,role:'authenticated'})]);await db.exec('set role authenticated');
  const legacyAgain=await db.query('select revision,payload from public.bettersms_real_state_v1');assert.equal(Number(legacyAgain.rows[0].revision),2);assert.equal(legacyAgain.rows[0].payload.profile.x1,'PHY','old account API sees pair updates');
  console.log('Pairing SQL: fictional legacy compatibility, key isolation, private reference, direct-SELECT denial, CAS, single-use invite and revocation PASS');
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exit(1);});
