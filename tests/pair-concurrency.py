#!/usr/bin/env python3
"""Run against an isolated Unix-socket PostgreSQL instance, fictional rows only.
Never points at Supabase or an existing application database.
"""
import base64, concurrent.futures, hashlib, json, os, subprocess, sys, time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
SOCKET='/home/user/bettersms-repair/qa-pg-socket'
assert os.path.isdir(SOCKET) and SOCKET.startswith('/home/user/')
BASE=['psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h',SOCKET,'-p','55432','-U','user','-d','postgres']
def run(sql,app='qa_driver',check=True):
 env={**os.environ,'PGAPPNAME':app}
 x=subprocess.run(BASE+['-c',sql],env=env,text=True,capture_output=True,timeout=15)
 if check and x.returncode: raise RuntimeError(x.stderr)
 return x
def start(sql,app):
 return subprocess.Popen(BASE+['-c',sql],env={**os.environ,'PGAPPNAME':app},text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
def wait_lock(app,kind,limit=5):
 end=time.monotonic()+limit
 while time.monotonic()<end:
  q=("select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid "
     "where a.application_name='"+app+"' and l.granted and "+kind)
  if int(run(q).stdout.strip() or '0')>0:return
  time.sleep(.04)
 raise RuntimeError('expected lock not acquired for '+app)
def result(p):
 out,err=p.communicate(timeout=10)
 if p.returncode:raise RuntimeError(err)
 return out

def digest(k):return hashlib.sha256(bytes.fromhex(k)).hexdigest()
def enroll(owner,key):
 claims=json.dumps({'sub':owner,'role':'authenticated'})
 run("select set_config('request.jwt.claims','"+claims+"',false);set role authenticated;select public.bettersms_pair_enroll_v1('"+digest(key)+"');")
def anon(call):return 'set role anon;'+call

def main():
 # This instance was initialized empty exclusively for this test.
 scaffold="""create role anon; create role authenticated; create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
 grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;"""
 fake={'math':{},'electives':{'x1':{},'x2':{},'x3':{}}}
 template=(ROOT/'sql/005_subject_reference_template.sql').read_text().replace('__PRIVATE_REFERENCE_BASE64__',base64.b64encode(json.dumps(fake).encode()).decode())
 for script in [scaffold,(ROOT/'sql/001_real_state.sql').read_text(),(ROOT/'sql/003_real_validator_hardening.sql').read_text(),template,(ROOT/'sql/007_pairing.sql').read_text()]:run(script)
 owner='b6214816-19a4-4636-a453-11ce6caa3811'
 run("insert into auth.users(id) values('"+owner+"')")
 a,b,c,d,e=['1a'*32,'2b'*32,'3c'*32,'4d'*32,'5e'*32]
 enroll(owner,a);enroll(owner,b)
 state=json.loads(subprocess.check_output(['node','-e',"console.log(JSON.stringify(require('./src/common/model.js').emptyState()))"],cwd=ROOT,text=True))
 def commit(key,math):
  x=json.loads(json.dumps(state));x['profile']['mathGroup']=math
  payload=json.dumps(x,separators=(',',':'))
  return run(anon("select revision from public.bettersms_pair_commit_v1('"+key+"',0,$data$"+payload+"$data$::jsonb);"),check=False)
 with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
  x,y=list(ex.map(lambda g:commit(a,g),['Gp1','Gp2']))
 assert sorted([x.returncode==0,y.returncode==0])==[False,True]
 loser=x if x.returncode else y
 assert 'revision_conflict' in loser.stderr,(x.stderr,y.stderr)
 assert run(anon("select revision from public.bettersms_pair_read_v1('"+a+"');")).stdout.strip()=='1'
 # A valid reader holds the credential row lock through its transaction.
 held=start(anon("begin;select revision from public.bettersms_pair_read_v1('"+a+"');select pg_sleep(1.5);commit;"),'qa_reader')
 wait_lock('qa_reader',"l.locktype='relation' and l.relation='public.bettersms_pair_keys_v1'::regclass and l.mode='RowShareLock'")
 t=time.monotonic();r=run(anon("select public.bettersms_pair_rotate_v1('"+a+"','"+digest(c)+"');"));elapsed=time.monotonic()-t
 result(held);assert r.stdout.strip()=='t' and elapsed>.7,elapsed
 for old in [a,b]:
  denied=run(anon("select * from public.bettersms_pair_read_v1('"+old+"');"),check=False)
  assert denied.returncode and 'invalid_pair' in denied.stderr
 assert run(anon("select revision from public.bettersms_pair_read_v1('"+c+"');")).stdout.strip()=='1'
 # Two distinct keys for the same space rotate concurrently. The second waits,
 # sees its key revoked, and fails without deadlocking or losing the first key.
 enroll(owner,d)
 held=start(anon("begin;select public.bettersms_pair_rotate_v1('"+c+"','"+digest(e)+"');select pg_sleep(1.5);commit;"),'qa_rotator')
 wait_lock('qa_rotator',"l.locktype='advisory' and l.mode='ExclusiveLock'")
 second=run(anon("select public.bettersms_pair_rotate_v1('"+d+"','"+digest(a)+"');"),check=False)
 result(held)
 assert second.returncode and 'invalid_pair' in second.stderr and 'deadlock detected' not in second.stderr,second.stderr
 assert run(anon("select revision from public.bettersms_pair_read_v1('"+e+"');")).stdout.strip()=='1'
 print('PostgreSQL 17 fictional concurrency: first-write CAS, reader/rotation locking, two-key rotation without deadlock, stale key rejection PASS')
if __name__=='__main__':main()
