-- Only fictional values and generated UUIDs. Every write is rolled back.
begin;
do $test$
declare
  u1 uuid := pg_catalog.gen_random_uuid(); u2 uuid := pg_catalog.gen_random_uuid();
  s jsonb := '{"schema":1,"homework":{"from":null,"items":[],"capturedAt":null,"source":null},"reminders":{"from":null,"items":[],"capturedAt":null,"source":null},"calendars":{"quiz":{},"detention":{}},"completed":{},"profile":{"mathGroup":"ALL","x1":"ALL","x2":"ALL","x3":"ALL","excludeSubjects":[],"teacherMap":{"math":{},"electives":{"x1":{},"x2":{},"x3":{}}}}}'::jsonb;
  p jsonb; days jsonb; n integer; r bigint; caught boolean;
begin
  execute 'set local role anon';
  caught:=false;begin perform count(*) from public.bettersms_real_state_v1;exception when insufficient_privilege then caught:=true;end;
  if not caught then raise exception 'anon read allowed';end if;
  caught:=false;begin perform * from public.bettersms_real_commit_v1(0,s);exception when insufficient_privilege then caught:=true;end;
  if not caught then raise exception 'anon commit allowed';end if;
  execute 'set local role authenticated';
  perform pg_catalog.set_config('request.jwt.claims',pg_catalog.json_build_object('sub',u1,'role','authenticated')::text,true);
  if auth.uid() is distinct from u1 then raise exception 'claim missing';end if;
  perform * from public.bettersms_real_commit_v1(0,s);
  select count(*),min(revision) into n,r from public.bettersms_real_state_v1;
  if n<>1 or r<>1 then raise exception 'initial row';end if;
  caught:=false;begin update public.bettersms_real_state_v1 set revision=20;exception when insufficient_privilege then caught:=true;end;
  if not caught then raise exception 'direct write allowed';end if;
  caught:=false;begin delete from public.bettersms_real_state_v1;exception when insufficient_privilege then caught:=true;end;
  if not caught then raise exception 'direct deletion allowed';end if;
  caught:=false;begin perform * from public.bettersms_real_commit_v1(0,s);exception when raise_exception then if sqlerrm='revision_conflict' then caught:=true;else raise;end if;end;
  if not caught then raise exception 'initial conflict not rejected';end if;
  caught:=false;begin perform * from public.bettersms_real_commit_v1(1,s||'{"rawHtml":"forbidden"}'::jsonb);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception 'unexpected root field accepted';end if;
  caught:=false;begin perform * from public.bettersms_real_commit_v1(1,pg_catalog.jsonb_set(s,'{homework}',(s->'homework')||'{"cookie":"forbidden"}'::jsonb));exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception 'unexpected nested field accepted';end if;
  caught:=false;begin perform * from public.bettersms_real_commit_v1(1,pg_catalog.jsonb_set(s,'{homework,source}','"not_allowed"'::jsonb));exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception 'invalid source accepted';end if;
  caught:=false;begin perform * from public.bettersms_real_commit_v1(1,null);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception 'null payload accepted';end if;
  -- Populate fictional homework and both months, to exercise the full shape.
  p:=pg_catalog.jsonb_set(s,'{homework}',pg_catalog.jsonb_build_object('from','2026-10-01','capturedAt','2026-10-29T12:00:00.000Z','source','ipad_bookmark','items',pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id','r-'||pg_catalog.repeat('a',64),'date','2026-10-29','dateISO','2026-10-29','subject','Fictional subject','content','Fictional task','teacher','ABC','time','20 minutes'))));
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('date','2026-10-'||pg_catalog.lpad(d::text,2,'0'),'schoolDay','','closure','','holiday',false) order by d)
    into days from pg_catalog.generate_series(1,31) as d;
  p:=pg_catalog.jsonb_set(p,'{calendars,quiz}',pg_catalog.jsonb_build_object('2026-10',pg_catalog.jsonb_build_object('capturedAt','2026-10-29T12:00:00.000Z','source','desktop_auto','days',days,'items',pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id','r-'||pg_catalog.repeat('b',64),'date','2026-10-03','subject','Fictional','title','Quiz','category','X1','notes','','author','ABC')))));
  p:=pg_catalog.jsonb_set(p,'{calendars,detention}',pg_catalog.jsonb_build_object('2026-10',pg_catalog.jsonb_build_object('capturedAt','2026-10-29T12:00:00.000Z','source','desktop_manual','days',days,'items',pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id','r-'||pg_catalog.repeat('c',64),'date','2026-10-03','status','scheduled','label','Fictional','detail','Fake')))));
  p:=pg_catalog.jsonb_set(p,'{completed}',pg_catalog.jsonb_build_object('r-'||pg_catalog.repeat('a',64),true));
  p:=pg_catalog.jsonb_set(p,'{profile,teacherMap,math}',pg_catalog.jsonb_build_object('Gp1','ABC'));
  perform * from public.bettersms_real_commit_v1(1,p);
  select min(revision) into r from public.bettersms_real_state_v1;
  if r<>2 then raise exception 'valid nested commit failed';end if;
  caught:=false;begin perform * from public.bettersms_real_commit_v1(1,s);exception when raise_exception then if sqlerrm='revision_conflict' then caught:=true;else raise;end if;end;
  if not caught then raise exception 'stale update allowed';end if;
  perform pg_catalog.set_config('request.jwt.claims',pg_catalog.json_build_object('sub',u2,'role','authenticated')::text,true);
  select count(*) into n from public.bettersms_real_state_v1;
  if n<>0 then raise exception 'other user row visible';end if;
  caught:=false;begin perform * from public.bettersms_real_commit_v1(2,s);exception when raise_exception then if sqlerrm='revision_conflict' then caught:=true;else raise;end if;end;
  if not caught then raise exception 'other user could target row';end if;
  perform * from public.bettersms_real_commit_v1(0,s);
  select count(*),min(revision) into n,r from public.bettersms_real_state_v1;
  if n<>1 or r<>1 then raise exception 'second account isolation';end if;
  execute 'reset role';
end;
$test$;
rollback;
select 'fictional RLS, isolation, CAS, schema and source checks PASS; transaction rolled back' as result;
