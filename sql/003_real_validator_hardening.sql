-- Tighten the real-data validator installed by 001. The deployed database
-- contains no user rows at the time of this migration. This preserves the
-- existing RPC, row-level policy, grants, revisions and fictional store.
-- Exact calendar dates, UTC timestamps and duplicate identifiers are checked
-- in addition to the original shape, size and permission checks.
create function public.bettersms_real_valid_date_v1(p_value text)
returns boolean language plpgsql immutable set search_path = pg_catalog
as $function$
begin
  if p_value is null or p_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     or pg_catalog.substr(p_value,1,4)::integer < 1000 then return false; end if;
  perform pg_catalog.make_date(pg_catalog.substr(p_value,1,4)::integer,
                              pg_catalog.substr(p_value,6,2)::integer,
                              pg_catalog.substr(p_value,9,2)::integer);
  return true;
exception when others then return false;
end;
$function$;
revoke all on function public.bettersms_real_valid_date_v1(text) from public, anon, authenticated;

create function public.bettersms_real_valid_timestamp_v1(p_value text)
returns boolean language plpgsql immutable set search_path = pg_catalog
as $function$
begin
  if p_value is null or pg_catalog.length(p_value)>30
     or p_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$'
     or not public.bettersms_real_valid_date_v1(pg_catalog.substr(p_value,1,10))
     or pg_catalog.substr(p_value,12,2)::integer>23
     or pg_catalog.substr(p_value,15,2)::integer>59
     or pg_catalog.substr(p_value,18,2)::integer>59 then return false; end if;
  return true;
exception when others then return false;
end;
$function$;
revoke all on function public.bettersms_real_valid_timestamp_v1(text) from public, anon, authenticated;

create or replace function public.bettersms_real_valid_payload_v1(p jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog
as $function$
declare
  v_kind text; v_key text; v_value jsonb; v_section jsonb; v_item jsonb;
  v_month text; v_snapshot jsonb; v_day jsonb; v_profile jsonb; v_map jsonb;
  v_count integer; v_days integer; v_n integer; v_source text;
begin
  if p is null or pg_catalog.octet_length(p::text) > 900000
     or not public.bettersms_real_exact_keys_v1(p,array['schema','homework','reminders','calendars','completed','profile'])
     or p->'schema' <> '1'::jsonb then return false; end if;
  foreach v_kind in array array['homework','reminders'] loop
    v_section := p->v_kind;
    if not public.bettersms_real_exact_keys_v1(v_section,array['from','items','capturedAt','source']) then return false; end if;
    if not (v_section->'from' = 'null'::jsonb or (pg_catalog.jsonb_typeof(v_section->'from')='string' and public.bettersms_real_valid_date_v1(v_section->>'from')))
       or not (v_section->'capturedAt' = 'null'::jsonb or (pg_catalog.jsonb_typeof(v_section->'capturedAt')='string' and public.bettersms_real_valid_timestamp_v1(v_section->>'capturedAt')))
       or not (v_section->'source' = 'null'::jsonb or v_section->>'source' in ('ipad_bookmark','desktop_manual','desktop_auto'))
       or pg_catalog.jsonb_typeof(v_section->'items') <> 'array' then return false; end if;
    if pg_catalog.jsonb_array_length(v_section->'items') > 1000 then return false; end if;
    select pg_catalog.count(distinct value->>'id') into v_n from pg_catalog.jsonb_array_elements(v_section->'items');
    if v_n <> pg_catalog.jsonb_array_length(v_section->'items') then return false; end if;
    for v_item in select value from pg_catalog.jsonb_array_elements(v_section->'items') loop
      if not public.bettersms_real_exact_keys_v1(v_item,array['id','date','dateISO','subject','content','teacher','time']) then return false; end if;
      if pg_catalog.jsonb_typeof(v_item->'id')<>'string' or v_item->>'id' !~ '^r-[0-9a-f]{64}$'
         or pg_catalog.jsonb_typeof(v_item->'dateISO')<>'string' or not public.bettersms_real_valid_date_v1(v_item->>'dateISO')
         or pg_catalog.jsonb_typeof(v_item->'date')<>'string' or (pg_catalog.length(v_item->>'date')>100 or pg_catalog.length(pg_catalog.btrim(v_item->>'date'))=0)
         or pg_catalog.jsonb_typeof(v_item->'subject')<>'string' or (pg_catalog.length(v_item->>'subject')>200 or pg_catalog.length(pg_catalog.btrim(v_item->>'subject'))=0)
         or pg_catalog.jsonb_typeof(v_item->'content')<>'string' or pg_catalog.length(v_item->>'content')>8000
         or pg_catalog.jsonb_typeof(v_item->'teacher')<>'string' or pg_catalog.length(v_item->>'teacher')>200
         or pg_catalog.jsonb_typeof(v_item->'time')<>'string' or pg_catalog.length(v_item->>'time')>100 then return false; end if;
    end loop;
  end loop;
  if not public.bettersms_real_exact_keys_v1(p->'calendars',array['quiz','detention']) then return false; end if;
  foreach v_kind in array array['quiz','detention'] loop
    if pg_catalog.jsonb_typeof(p->'calendars'->v_kind)<>'object' then return false; end if;
    select pg_catalog.count(*) into v_count from pg_catalog.jsonb_object_keys(p->'calendars'->v_kind);
    if v_count>24 then return false; end if;
    for v_month,v_snapshot in select key,value from pg_catalog.jsonb_each(p->'calendars'->v_kind) loop
      if v_month !~ '^[12][0-9]{3}-(0[1-9]|1[0-2])$'
         or not public.bettersms_real_exact_keys_v1(v_snapshot,array['days','items','capturedAt','source'])
         or not (v_snapshot->'capturedAt' = 'null'::jsonb or (pg_catalog.jsonb_typeof(v_snapshot->'capturedAt')='string' and public.bettersms_real_valid_timestamp_v1(v_snapshot->>'capturedAt')))
         or not (v_snapshot->'source' = 'null'::jsonb or v_snapshot->>'source' in ('ipad_bookmark','desktop_manual','desktop_auto'))
         or pg_catalog.jsonb_typeof(v_snapshot->'days')<>'array' or pg_catalog.jsonb_typeof(v_snapshot->'items')<>'array' then return false; end if;
      v_days := extract(day from (pg_catalog.to_date(v_month||'-01','YYYY-MM-DD') + interval '1 month - 1 day'))::integer;
      if pg_catalog.jsonb_array_length(v_snapshot->'days')<>v_days or pg_catalog.jsonb_array_length(v_snapshot->'items')>1000 then return false; end if;
      select pg_catalog.count(distinct value->>'id') into v_n from pg_catalog.jsonb_array_elements(v_snapshot->'items');
      if v_n <> pg_catalog.jsonb_array_length(v_snapshot->'items') then return false; end if;
      select pg_catalog.count(distinct value->>'date') into v_n from pg_catalog.jsonb_array_elements(v_snapshot->'days');
      if v_n<>v_days then return false; end if;
      for v_day in select value from pg_catalog.jsonb_array_elements(v_snapshot->'days') loop
        if not public.bettersms_real_exact_keys_v1(v_day,array['date','schoolDay','closure','holiday'])
           or pg_catalog.jsonb_typeof(v_day->'date')<>'string' or (v_day->>'date' !~ ('^'||v_month||'-[0-9]{2}$') or not public.bettersms_real_valid_date_v1(v_day->>'date'))
           or pg_catalog.jsonb_typeof(v_day->'schoolDay')<>'string' or pg_catalog.length(v_day->>'schoolDay')>80
           or pg_catalog.jsonb_typeof(v_day->'closure')<>'string' or pg_catalog.length(v_day->>'closure')>500
           or pg_catalog.jsonb_typeof(v_day->'holiday')<>'boolean' then return false; end if;
      end loop;
      for v_item in select value from pg_catalog.jsonb_array_elements(v_snapshot->'items') loop
        if v_kind='quiz' then
          if not public.bettersms_real_exact_keys_v1(v_item,array['id','date','subject','title','category','notes','author'])
             or pg_catalog.jsonb_typeof(v_item->'subject')<>'string' or (pg_catalog.length(v_item->>'subject')>200 or pg_catalog.length(pg_catalog.btrim(v_item->>'subject'))=0)
             or pg_catalog.jsonb_typeof(v_item->'title')<>'string' or (pg_catalog.length(v_item->>'title')>1000 or pg_catalog.length(pg_catalog.btrim(v_item->>'title'))=0)
             or pg_catalog.jsonb_typeof(v_item->'category')<>'string' or pg_catalog.length(v_item->>'category')>200
             or pg_catalog.jsonb_typeof(v_item->'notes')<>'string' or pg_catalog.length(v_item->>'notes')>8000
             or pg_catalog.jsonb_typeof(v_item->'author')<>'string' or pg_catalog.length(v_item->>'author')>200 then return false; end if;
        else
          if not public.bettersms_real_exact_keys_v1(v_item,array['id','date','status','label','detail'])
             or pg_catalog.jsonb_typeof(v_item->'status')<>'string' or v_item->>'status' not in ('scheduled','attended','absent','postponed','cancelled','exempted')
             or pg_catalog.jsonb_typeof(v_item->'label')<>'string' or (pg_catalog.length(v_item->>'label')>200 or pg_catalog.length(pg_catalog.btrim(v_item->>'label'))=0)
             or pg_catalog.jsonb_typeof(v_item->'detail')<>'string' or pg_catalog.length(v_item->>'detail')>8000 then return false; end if;
        end if;
        if pg_catalog.jsonb_typeof(v_item->'id')<>'string' or v_item->>'id' !~ '^r-[0-9a-f]{64}$'
           or pg_catalog.jsonb_typeof(v_item->'date')<>'string' or (v_item->>'date' !~ ('^'||v_month||'-[0-9]{2}$') or not public.bettersms_real_valid_date_v1(v_item->>'date')) then return false; end if;
      end loop;
    end loop;
  end loop;
  if pg_catalog.jsonb_typeof(p->'completed')<>'object' then return false; end if;
  select pg_catalog.count(*) into v_count from pg_catalog.jsonb_object_keys(p->'completed');
  if v_count>5000 then return false; end if;
  for v_key,v_value in select key,value from pg_catalog.jsonb_each(p->'completed') loop
    if v_key !~ '^r-[0-9a-f]{64}$' or pg_catalog.jsonb_typeof(v_value)<>'boolean' then return false; end if;
  end loop;
  v_profile:=p->'profile';
  if not public.bettersms_real_exact_keys_v1(v_profile,array['mathGroup','x1','x2','x3','excludeSubjects','teacherMap'])
     or pg_catalog.jsonb_typeof(v_profile->'mathGroup')<>'string' or v_profile->>'mathGroup' not in ('ALL','Gp1','Gp2','Gp3','Gp4','Gp5','Gp6') then return false; end if;
  foreach v_key in array array['x1','x2','x3'] loop
    if pg_catalog.jsonb_typeof(v_profile->v_key)<>'string' or v_profile->>v_key !~ '^(ALL|[A-Z]{1,8})$' then return false; end if;
  end loop;
  if pg_catalog.jsonb_typeof(v_profile->'excludeSubjects')<>'array' then return false; end if;
  if pg_catalog.jsonb_array_length(v_profile->'excludeSubjects')>100 then return false; end if;
  for v_value in select value from pg_catalog.jsonb_array_elements(v_profile->'excludeSubjects') loop
    if pg_catalog.jsonb_typeof(v_value)<>'string' or (pg_catalog.length(v_value #>> '{}')>200 or pg_catalog.length(pg_catalog.btrim(v_value #>> '{}'))=0) then return false; end if;
  end loop;
  v_map:=v_profile->'teacherMap';
  if not public.bettersms_real_exact_keys_v1(v_map,array['math','electives']) or pg_catalog.jsonb_typeof(v_map->'math')<>'object'
     or not public.bettersms_real_exact_keys_v1(v_map->'electives',array['x1','x2','x3']) then return false; end if;
  select pg_catalog.count(*) into v_count from pg_catalog.jsonb_object_keys(v_map->'math');
  if v_count>6 then return false; end if;
  for v_key,v_value in select key,value from pg_catalog.jsonb_each(v_map->'math') loop
    if v_key !~ '^Gp[1-6]$' or pg_catalog.jsonb_typeof(v_value)<>'string' or v_value #>> '{}' !~ '^[A-Z]{2,8}$' then return false; end if;
  end loop;
  foreach v_kind in array array['x1','x2','x3'] loop
    if pg_catalog.jsonb_typeof(v_map->'electives'->v_kind)<>'object' then return false; end if;
    select pg_catalog.count(*) into v_count from pg_catalog.jsonb_object_keys(v_map->'electives'->v_kind);
    if v_count>30 then return false; end if;
    for v_key,v_value in select key,value from pg_catalog.jsonb_each(v_map->'electives'->v_kind) loop
      if v_key !~ '^[A-Z]{1,8}$' or pg_catalog.jsonb_typeof(v_value)<>'string' or v_value #>> '{}' !~ '^[A-Z]{2,8}$' then return false; end if;
    end loop;
  end loop;
  return true;
exception when others then return false;
end;
$function$;
revoke all on function public.bettersms_real_valid_payload_v1(jsonb) from public, anon, authenticated;
