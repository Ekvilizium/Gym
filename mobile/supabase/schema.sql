begin;

create table if not exists public.gym_native_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  revision bigint not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.gym_native_snapshots enable row level security;
revoke all on public.gym_native_snapshots from public, anon, authenticated;
grant select, insert, update, delete on public.gym_native_snapshots to authenticated;

drop policy if exists "read own snapshot" on public.gym_native_snapshots;
drop policy if exists "insert own snapshot" on public.gym_native_snapshots;
drop policy if exists "update own snapshot" on public.gym_native_snapshots;
drop policy if exists "delete own snapshot" on public.gym_native_snapshots;
create policy "read own snapshot" on public.gym_native_snapshots for select to authenticated using (auth.uid() = user_id);
create policy "insert own snapshot" on public.gym_native_snapshots for insert to authenticated with check (auth.uid() = user_id);
create policy "update own snapshot" on public.gym_native_snapshots for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "delete own snapshot" on public.gym_native_snapshots for delete to authenticated using (auth.uid() = user_id);

create or replace function public.gym_save_native_snapshot(expected_user uuid, expected_revision bigint, snapshot jsonb)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  next_revision bigint;
begin
  if auth.uid() is null or expected_user is distinct from auth.uid() then
    raise insufficient_privilege using message = 'Sign in to this account first';
  end if;
  if snapshot is null or jsonb_typeof(snapshot) <> 'object' or snapshot->>'format' is distinct from 'gym-native-v1' then
    raise invalid_parameter_value using message = 'Invalid diary snapshot';
  end if;

  if expected_revision = 0 then
    insert into public.gym_native_snapshots (user_id, payload)
    values (expected_user, snapshot - 'photos' || '{"photos": []}'::jsonb)
    on conflict (user_id) do nothing
    returning revision into next_revision;
  else
    update public.gym_native_snapshots
    set payload = snapshot - 'photos' || '{"photos": []}'::jsonb, revision = revision + 1, updated_at = now()
    where user_id = expected_user and revision = expected_revision
    returning revision into next_revision;
  end if;

  return next_revision;
end;
$function$;

create or replace function public.gym_delete_native_account(expected_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or expected_user is distinct from auth.uid() then
    raise insufficient_privilege using message = 'Sign in to this account first';
  end if;
  delete from auth.users where id = expected_user;
end;
$function$;

revoke all on function public.gym_save_native_snapshot(uuid, bigint, jsonb) from public, anon;
revoke all on function public.gym_delete_native_account(uuid) from public, anon;
grant execute on function public.gym_save_native_snapshot(uuid, bigint, jsonb) to authenticated;
grant execute on function public.gym_delete_native_account(uuid) to authenticated;

commit;
