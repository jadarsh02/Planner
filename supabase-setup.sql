-- Run in a dedicated Supabase project's SQL Editor. This planner is PUBLIC.
-- Anyone using its publishable key can read and replace valid planner content.
begin;

create schema if not exists planner_private;
revoke all on schema planner_private from public, anon, authenticated;

create table if not exists planner_private.shared_planner (
  id integer primary key check (id = 1),
  revision bigint not null default 0 check (revision between 0 and 9007199254740991),
  payload jsonb,
  updated_at timestamptz not null default now()
);
alter table planner_private.shared_planner enable row level security;
revoke all on planner_private.shared_planner from public, anon, authenticated;
insert into planner_private.shared_planner (id) values (1) on conflict do nothing;

create or replace function planner_private.valid_date(value text)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if value is null or value !~ '^2027-[0-9]{2}-[0-9]{2}$' then return false; end if;
  return value::date between date '2027-01-01' and date '2027-12-31';
exception when invalid_datetime_format or datetime_field_overflow then
  return false;
end;
$$;

create or replace function planner_private.text_ok(value jsonb, max_length integer)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(value) = 'string' and char_length(value #>> '{}') <= max_length, false);
$$;

create or replace function planner_private.validate_payload(value jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  item jsonb; entry jsonb; period jsonb; task jsonb; text_value jsonb;
  day_key text; habit_id text; previous_end text; task_ids text[]; origins text[];
  habit_ids text[] := '{}'; period_index integer;
begin
  if not coalesce(
    jsonb_typeof(value) = 'object' and value->'version' = '1'::jsonb
    and jsonb_typeof(value->'days') = 'object'
    and jsonb_typeof(value->'habits') = 'array'
    and jsonb_typeof(value->'habitLog') = 'object', false)
    or octet_length(value::text) > 5242880 then
    raise exception 'Invalid planner data or payload exceeds 5 MB' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_each(value->'days')) > 365
    or jsonb_array_length(value->'habits') > 30
    or (select count(*) from jsonb_each(value->'habitLog')) > 365 then
    raise exception 'Planner limits exceeded' using errcode = '22023';
  end if;

  for item in select * from jsonb_array_elements(value->'habits') loop
    habit_id := item->>'id';
    if not coalesce(
      jsonb_typeof(item) = 'object' and planner_private.text_ok(item->'id', 100)
      and habit_id ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]*$' and not habit_id = any(habit_ids)
      and planner_private.text_ok(item->'name', 80) and btrim(item->>'name') <> ''
      and jsonb_typeof(item->'periods') = 'array', false) then
      raise exception 'Invalid habit' using errcode = '22023';
    end if;
    if jsonb_array_length(item->'periods') not between 1 and 365 then
      raise exception 'Invalid habit periods' using errcode = '22023';
    end if;
    habit_ids := array_append(habit_ids, habit_id);
    previous_end := null;
    period_index := 0;
    for period in select * from jsonb_array_elements(item->'periods') loop
      if not coalesce(
        jsonb_typeof(period) = 'object'
        and jsonb_typeof(period->'start') = 'string'
        and planner_private.valid_date(period->>'start')
        and (period->'end' = 'null'::jsonb or (
          jsonb_typeof(period->'end') = 'string'
          and planner_private.valid_date(period->>'end') and period->>'end' >= period->>'start'))
        and (period_index = 0 or (previous_end is not null and period->>'start' >= previous_end)), false) then
        raise exception 'Invalid habit period' using errcode = '22023';
      end if;
      previous_end := period->>'end';
      period_index := period_index + 1;
    end loop;
  end loop;

  for day_key, item in select * from jsonb_each(value->'days') loop
    if not coalesce(
      planner_private.valid_date(day_key) and jsonb_typeof(item) = 'object'
      and jsonb_typeof(item->'priorities') = 'array'
      and jsonb_typeof(item->'schedule') = 'array'
      and jsonb_typeof(item->'tasks') = 'array'
      and planner_private.text_ok(item->'notes', 20000)
      and item->>'gymGroup' in ('Chest','Back','Shoulders','Legs','Arms','Core'), false) then
      raise exception 'Invalid daily plan' using errcode = '22023';
    end if;
    if jsonb_array_length(item->'priorities') <> 3 or jsonb_array_length(item->'schedule') <> 24
      or jsonb_array_length(item->'tasks') > 200 then
      raise exception 'Invalid daily plan limits' using errcode = '22023';
    end if;
    for text_value in select * from jsonb_array_elements(item->'priorities') loop
      if not planner_private.text_ok(text_value, 500) then
        raise exception 'Invalid priority' using errcode = '22023';
      end if;
    end loop;
    for text_value in select * from jsonb_array_elements(item->'schedule') loop
      if not planner_private.text_ok(text_value, 2000) then
        raise exception 'Invalid schedule entry' using errcode = '22023';
      end if;
    end loop;
    task_ids := '{}'; origins := '{}';
    for task in select * from jsonb_array_elements(item->'tasks') loop
      if not coalesce(
        jsonb_typeof(task) = 'object'
        and planner_private.text_ok(task->'id', 100) and task->>'id' ~ '^[a-zA-Z0-9_-]+$'
        and planner_private.text_ok(task->'originId', 100) and task->>'originId' ~ '^[a-zA-Z0-9_-]+$'
        and not (task->>'id') = any(task_ids) and not (task->>'originId') = any(origins)
        and planner_private.text_ok(task->'text', 500) and btrim(task->>'text') <> ''
        and jsonb_typeof(task->'done') = 'boolean'
        and (task->'carriedFrom' = 'null'::jsonb or (
          jsonb_typeof(task->'carriedFrom') = 'string'
          and planner_private.valid_date(task->>'carriedFrom') and task->>'carriedFrom' < day_key)), false) then
        raise exception 'Invalid to-do' using errcode = '22023';
      end if;
      task_ids := array_append(task_ids, task->>'id');
      origins := array_append(origins, task->>'originId');
    end loop;
  end loop;

  for day_key, item in select * from jsonb_each(value->'habitLog') loop
    if not coalesce(planner_private.valid_date(day_key) and jsonb_typeof(item) = 'object', false) then
      raise exception 'Invalid habit log date' using errcode = '22023';
    end if;
    for habit_id, entry in select * from jsonb_each(item) loop
      if not habit_id = any(habit_ids) or entry <> 'true'::jsonb then
        raise exception 'Invalid habit completion' using errcode = '22023';
      end if;
    end loop;
  end loop;
end;
$$;

create or replace function public.planner_read()
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object('revision', revision, 'payload', payload)
  from planner_private.shared_planner where id = 1;
$$;

create or replace function public.planner_write(expected_revision bigint, new_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare current_revision bigint;
begin
  select revision into current_revision from planner_private.shared_planner where id = 1 for update;
  if expected_revision is null or expected_revision <> current_revision then
    return jsonb_build_object('ok', false, 'revision', current_revision);
  end if;
  perform planner_private.validate_payload(new_payload);
  update planner_private.shared_planner
    set payload = new_payload, revision = revision + 1, updated_at = now() where id = 1;
  return jsonb_build_object('ok', true, 'revision', current_revision + 1);
end;
$$;

revoke all on all functions in schema planner_private from public, anon, authenticated;
revoke all on function public.planner_read() from public, anon, authenticated;
revoke all on function public.planner_write(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.planner_read() to anon;
grant execute on function public.planner_write(bigint, jsonb) to anon;
notify pgrst, 'reload schema';
commit;
