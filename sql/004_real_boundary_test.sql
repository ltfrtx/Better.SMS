-- Fictional-only validation/boundary tests. Every write is rolled back.
begin;
do $test$
declare
  u uuid := pg_catalog.gen_random_uuid();
  s jsonb := '{"schema":1,"homework":{"from":null,"items":[],"capturedAt":null,"source":null},"reminders":{"from":null,"items":[],"capturedAt":null,"source":null},"calendars":{"quiz":{},"detention":{}},"completed":{},"profile":{"mathGroup":"ALL","x1":"ALL","x2":"ALL","x3":"ALL","excludeSubjects":[],"teacherMap":{"math":{},"electives":{"x1":{},"x2":{},"x3":{}}}}}'::jsonb;
  p jsonb; bad jsonb; item jsonb; quiz jsonb; days jsonb; many jsonb;
  snap jsonb; months jsonb; d date; monthtext text; i integer; caught boolean;
begin
  if not public.bettersms_real_valid_date_v1('2024-02-29')
     or not public.bettersms_real_valid_date_v1('2026-10-31')
     or public.bettersms_real_valid_date_v1('2026-02-29')
     or public.bettersms_real_valid_date_v1('2026-10-00')
     or public.bettersms_real_valid_date_v1('2026-10-32')
     or public.bettersms_real_valid_date_v1('0000-01-01')
     or not public.bettersms_real_valid_timestamp_v1('2026-10-29T12:00:00.000Z')
     or public.bettersms_real_valid_timestamp_v1('2026-02-30T12:00:00.000Z')
     or public.bettersms_real_valid_timestamp_v1('2026-10-29T25:00:00.000Z')
     or public.bettersms_real_valid_timestamp_v1('2026-10-29T12:60:00.000Z') then
    raise exception 'strict date/timestamp helper test failed';
  end if;
  execute 'set local role authenticated';
  perform pg_catalog.set_config('request.jwt.claims',pg_catalog.json_build_object('sub',u,'role','authenticated')::text,true);
  perform * from public.bettersms_real_commit_v1(0,s);
  item := pg_catalog.jsonb_build_object('id','r-'||pg_catalog.repeat('a',64),'date','2024-02-29','dateISO','2024-02-29','subject','Fictional','content','Task','teacher','ABC','time','20');
  p := pg_catalog.jsonb_set(s,'{homework}',pg_catalog.jsonb_build_object('from','2024-02-29','items',pg_catalog.jsonb_build_array(item),'capturedAt','2026-10-29T12:00:00.000Z','source','ipad_bookmark'));
  perform * from public.bettersms_real_commit_v1(1,p);
  bad:=pg_catalog.jsonb_set(p,'{homework,from}','"2026-02-29"'::jsonb);
  caught:=false;begin perform * from public.bettersms_real_commit_v1(2,bad);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception 'invalid start date accepted';end if;
  bad:=pg_catalog.jsonb_set(p,'{homework,items,0,dateISO}','"2026-10-32"'::jsonb);
  caught:=false;begin perform * from public.bettersms_real_commit_v1(2,bad);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception 'invalid item date accepted';end if;
  bad:=pg_catalog.jsonb_set(p,'{homework,capturedAt}','"2026-13-40T99:99:99Z"'::jsonb);
  caught:=false;begin perform * from public.bettersms_real_commit_v1(2,bad);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception 'invalid timestamp accepted';end if;
  bad:=pg_catalog.jsonb_set(p,'{homework,items}',pg_catalog.jsonb_build_array(item,item));
  caught:=false;begin perform * from public.bettersms_real_commit_v1(2,bad);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception 'duplicate item id accepted';end if;
  bad:=pg_catalog.jsonb_set(p,'{homework,items,0,subject}','"   "'::jsonb);
  caught:=false;begin perform * from public.bettersms_real_commit_v1(2,bad);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception 'blank subject accepted';end if;
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('date','2026-10-'||pg_catalog.lpad(n::text,2,'0'),'schoolDay','','closure','','holiday',false) order by n)
    into days from pg_catalog.generate_series(1,31) as n;
  quiz:=pg_catalog.jsonb_build_object('id','r-'||pg_catalog.repeat('b',64),'date','2026-10-03','subject','Fictional','title','Quiz','category','X1','notes','','author','ABC');
  snap:=pg_catalog.jsonb_build_object('capturedAt','2026-10-29T12:00:00.000Z','source','desktop_auto','days',days,'items',pg_catalog.jsonb_build_array(quiz));
  p:=pg_catalog.jsonb_set(s,'{calendars,quiz}',pg_catalog.jsonb_build_object('2026-10',snap));
  bad:=pg_catalog.jsonb_set(p,'{calendars,quiz,2026-10,days,30,date}','"2026-10-32"'::jsonb);
  caught:=false;begin perform * from public.bettersms_real_commit_v1(2,bad);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception 'invalid calendar day accepted';end if;
  bad:=pg_catalog.jsonb_set(p,'{calendars,quiz,2026-10,items,0,date}','"2026-10-32"'::jsonb);
  caught:=false;begin perform * from public.bettersms_real_commit_v1(2,bad);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception 'invalid calendar event date accepted';end if;
  bad:=pg_catalog.jsonb_set(p,'{calendars,quiz,2026-10,items}',pg_catalog.jsonb_build_array(quiz,quiz));
  caught:=false;begin perform * from public.bettersms_real_commit_v1(2,bad);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception 'duplicate calendar id accepted';end if;
  perform * from public.bettersms_real_commit_v1(2,p);
  -- Inclusive item bound; generated records contain no private data.
  select pg_catalog.jsonb_agg(item || pg_catalog.jsonb_build_object('id','r-'||pg_catalog.lpad(pg_catalog.to_hex(n),64,'0')) order by n)
    into many from pg_catalog.generate_series(1,1000) as n;
  p:=pg_catalog.jsonb_set(s,'{homework,items}',many);
  perform * from public.bettersms_real_commit_v1(3,p);
  bad:=pg_catalog.jsonb_set(p,'{homework,items}',many||pg_catalog.jsonb_build_array(item));
  caught:=false;begin perform * from public.bettersms_real_commit_v1(4,bad);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception '1001 homework items accepted';end if;
  -- Inclusive completed-state bound.
  select pg_catalog.jsonb_object_agg('r-'||pg_catalog.lpad(pg_catalog.to_hex(n),64,'0'),true)
    into many from pg_catalog.generate_series(1,5000) as n;
  p:=pg_catalog.jsonb_set(s,'{completed}',many);
  perform * from public.bettersms_real_commit_v1(4,p);
  bad:=pg_catalog.jsonb_set(p,'{completed}',many||pg_catalog.jsonb_build_object('r-'||pg_catalog.repeat('f',64),true));
  caught:=false;begin perform * from public.bettersms_real_commit_v1(5,bad);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception '5001 completed flags accepted';end if;
  -- Exactly 24 valid distinct months are allowed, the 25th is rejected.
  months:='{}'::jsonb;
  for i in 0..24 loop
    d:=(date '2024-01-01' + (i||' month')::interval)::date;
    monthtext:=pg_catalog.to_char(d,'YYYY-MM');
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('date',pg_catalog.to_char(d+n,'YYYY-MM-DD'),'schoolDay','','closure','','holiday',false) order by n)
      into days from pg_catalog.generate_series(0,(d+interval '1 month - 1 day')::date-d) as n;
    snap:=pg_catalog.jsonb_build_object('capturedAt','2026-10-29T12:00:00.000Z','source','desktop_auto','days',days,'items','[]'::jsonb);
    months:=months||pg_catalog.jsonb_build_object(monthtext,snap);
    if i=23 then
      p:=pg_catalog.jsonb_set(s,'{calendars,quiz}',months);
      perform * from public.bettersms_real_commit_v1(5,p);
    end if;
  end loop;
  bad:=pg_catalog.jsonb_set(s,'{calendars,quiz}',months);
  caught:=false;begin perform * from public.bettersms_real_commit_v1(6,bad);exception when invalid_parameter_value then caught:=true;end;
  if not caught then raise exception '25 calendar months accepted';end if;
  execute 'reset role';
end;
$test$;
rollback;
select 'fictional invalid date/timestamp, duplicate ID and item/flag/month boundaries PASS; transaction rolled back' as result;
