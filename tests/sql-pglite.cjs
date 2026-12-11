'use strict';
const fs=require('fs');const path=require('path');
const {PGlite}=require('@electric-sql/pglite');
(async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
    grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;`);
  await db.exec(fs.readFileSync(path.join(__dirname,'../sql/001_real_state.sql'),'utf8'));
  // Exercise the original commit first, then replace its validator and test
  // again in the same database session, just like the remote deployment.
  const security=fs.readFileSync(path.join(__dirname,'../sql/002_real_security_test.sql'),'utf8');
  await db.exec(security);
  await db.exec(fs.readFileSync(path.join(__dirname,'../sql/003_real_validator_hardening.sql'),'utf8'));
  const result=await db.exec(security);
  const boundary=await db.exec(fs.readFileSync(path.join(__dirname,'../sql/004_real_boundary_test.sql'),'utf8'));
  // Instantiate the deployment template with fictional values ONLY.
  const fake=require('./synthetic-map.cjs').map(), encoded=Buffer.from(JSON.stringify(fake)).toString('base64');
  const template=fs.readFileSync(path.join(__dirname,'../sql/005_subject_reference_template.sql'),'utf8');
  if((template.match(/__PRIVATE_REFERENCE_BASE64__/g)||[]).length!==1)throw Error('template marker missing');
  await db.exec(template.replace('__PRIVATE_REFERENCE_BASE64__',encoded));
  const refResult=await db.exec(fs.readFileSync(path.join(__dirname,'../sql/006_reference_security_test.sql'),'utf8'));
  const metadata=await db.query(`select c.relrowsecurity as rls, has_table_privilege('anon',c.oid,'SELECT') as anon_select,
    has_table_privilege('authenticated',c.oid,'SELECT') as auth_select,
    has_table_privilege('authenticated',c.oid,'INSERT') as auth_insert,
    has_table_privilege('authenticated',c.oid,'UPDATE') as auth_update,
    has_table_privilege('authenticated',c.oid,'DELETE') as auth_delete
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='bettersms_subject_reference_v1'`);
  const x=metadata.rows[0];if(!x.rls||x.anon_select||!x.auth_select||x.auth_insert||x.auth_update||x.auth_delete)throw Error('reference grants mismatch');
  console.log(refResult.at(-1).rows);
  const after=await db.query('select count(*) as n from public.bettersms_real_state_v1');
  if(Number(after.rows[0].n)!==0)throw Error('test data was not rolled back');
  console.log('PGlite PostgreSQL migrations + fictional security and boundary transactions: PASS; row count 0');
  console.log(result.at(-1).rows,boundary.at(-1).rows);
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exit(1);});
