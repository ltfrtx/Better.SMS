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
  const after=await db.query('select count(*) as n from public.bettersms_real_state_v1');
  if(Number(after.rows[0].n)!==0)throw Error('test data was not rolled back');
  console.log('PGlite PostgreSQL migrations + fictional security and boundary transactions: PASS; row count 0');
  console.log(result.at(-1).rows,boundary.at(-1).rows);
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exit(1);});
