-- 0001: исходная схема Gym 29 (auth + документный дневник). На существующей БД не выполняется:
-- мигратор отмечает её применённой, если auth.users уже есть.
create role anon;
create role authenticated;
create role gymapi login in role authenticated;
create schema auth;
create table auth.users(id uuid primary key default gen_random_uuid(), google_sub text unique not null, email text not null, release int not null default 0, created_at timestamptz not null default now());
create table auth.sessions(token text primary key, owner uuid references auth.users on delete cascade, expires timestamptz not null default now()+interval '30 days');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('gym.owner',true),'')::uuid $$;
grant usage on schema auth to authenticated;
grant select,insert,update(release,email) on auth.users to gymapi;
grant select,insert,delete on auth.sessions to gymapi;
alter role gymapi set statement_timeout='10s';

create table if not exists public.gym_account_records (
  owner_id uuid not null references auth.users(id) on delete cascade,
  record_key text not null,
  revision bigint not null check (revision > 0),
  payload jsonb check (payload is null or jsonb_typeof(payload) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (owner_id, record_key)
);

create table if not exists public.gym_account_mutations (
  owner_id uuid not null references auth.users(id) on delete cascade,
  mutation_id uuid not null,
  primary key (owner_id, mutation_id)
);

alter table public.gym_account_records enable row level security;
alter table public.gym_account_mutations enable row level security;

revoke all on public.gym_account_records, public.gym_account_mutations from public, anon, authenticated;
grant select on public.gym_account_records to authenticated;

drop policy if exists "read own Gym records" on public.gym_account_records;
create policy "read own Gym records" on public.gym_account_records
  for select to authenticated
  using ((select auth.uid()) = owner_id);

create or replace function public.gym_read_account()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  snapshot jsonb;
begin
  if owner is null then
    raise exception 'Sign in to Gym first' using errcode = '42501';
  end if;

  select coalesce(jsonb_object_agg(record_key, jsonb_build_object(
    'revision', revision, 'value', payload
  )), '{}'::jsonb)
    into snapshot
    from public.gym_account_records
    where owner_id = owner;
  return snapshot;
end;
$$;

-- Writes are available through this function only. The authenticated token
-- supplies the owner and a single transaction checks all affected revisions.
create or replace function public.gym_apply_account_patch(p_mutation_id uuid, p_records jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  entry jsonb;
  name text;
  expected bigint;
  current_revision bigint;
  conflicts jsonb := '[]'::jsonb;
begin
  if owner is null then
    raise exception 'Sign in to Gym first' using errcode = '42501';
  end if;
  if p_mutation_id is null or jsonb_typeof(p_records) is distinct from 'array' then
    raise exception 'Invalid Gym mutation' using errcode = '22023';
  end if;
  if jsonb_array_length(p_records) = 0 or
    jsonb_array_length(p_records) <> (
      select count(distinct value->>'key') from jsonb_array_elements(p_records)
    ) then
    raise exception 'Invalid Gym records' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(owner::text, 0));
  if exists (
    select 1 from public.gym_account_mutations
    where owner_id = owner and mutation_id = p_mutation_id
  ) then
    return jsonb_build_object('status', 'applied');
  end if;

  for entry in select value from jsonb_array_elements(p_records)
  loop
    name := entry->>'key';
    if jsonb_typeof(entry) is distinct from 'object'
      or name is null
      or length(name) > 512
      or (name <> '@settings' and name !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[|][^|]+[|][^|]+$')
      or jsonb_typeof(entry->'revision') is distinct from 'number'
      or (entry->>'revision') !~ '^[0-9]+$'
      or jsonb_typeof(entry->'value') is null
      or jsonb_typeof(entry->'value') not in ('object', 'null')
      or (entry->'value') ? 'progressPhotos'
      or (name = '@settings' and (
        jsonb_typeof(entry->'value') is distinct from 'object'
        or (entry->'value') ? 'sessions'
      ))
      or (name <> '@settings' and jsonb_typeof(entry->'value') = 'object'
        and (entry->'value'->>'date') is distinct from split_part(name, '|', 1))
    then
      raise exception 'Invalid Gym record' using errcode = '22023';
    end if;

    expected := (entry->>'revision')::bigint;
    select revision into current_revision from public.gym_account_records
    where owner_id = owner and record_key = name;
    if coalesce(current_revision, 0) <> expected then
      conflicts := conflicts || jsonb_build_array(name);
    end if;
  end loop;

  if jsonb_array_length(conflicts) > 0 then
    return jsonb_build_object('status', 'conflict', 'keys', conflicts);
  end if;

  insert into public.gym_account_records (owner_id, record_key, revision, payload)
    select owner, value->>'key', (value->>'revision')::bigint + 1,
           nullif(value->'value', 'null'::jsonb)
    from jsonb_array_elements(p_records)
  on conflict (owner_id, record_key) do update
    set revision = excluded.revision, payload = excluded.payload, updated_at = now();

  insert into public.gym_account_mutations (owner_id, mutation_id) values (owner, p_mutation_id);
  return jsonb_build_object('status', 'applied');
end;
$$;

revoke all on function public.gym_read_account() from public, anon, authenticated;
revoke all on function public.gym_apply_account_patch(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.gym_read_account() to authenticated;
grant execute on function public.gym_apply_account_patch(uuid, jsonb) to authenticated;

