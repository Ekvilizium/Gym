-- 0002: гранулярные записи, журнал изменений, медиа, учёт сессий.
-- Старые таблицы gym_account_* не удаляются: данные копируются, оригинал остаётся для отката.

create schema if not exists app;
grant usage on schema app to gymapi;

create sequence if not exists app.change_seq as bigint;
grant usage on sequence app.change_seq to gymapi;

create table app.records (
  owner_id   uuid   not null references auth.users(id) on delete cascade,
  kind       text   not null check (kind in ('workout','plan','exercise','body','photo','pref','day')),
  id         text   not null check (id ~ '^[A-Za-z0-9_.:@|-]{1,96}$'),
  rev        bigint not null check (rev > 0),
  data       jsonb  check (data is null or jsonb_typeof(data) = 'object'),  -- null = удалено (надгробие)
  seq        bigint not null default nextval('app.change_seq'),
  last_mid   uuid   not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, kind, id),
  check (data is null or pg_column_size(data) <= 400000)
);
create unique index records_feed on app.records (owner_id, seq);

create table app.media (
  owner_id   uuid   not null references auth.users(id) on delete cascade,
  id         uuid   not null,
  mime       text   not null check (mime in ('image/jpeg','image/webp','image/png')),
  bytes      integer not null check (bytes between 1 and 8388608),
  sha256     text   not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  primary key (owner_id, id)
);

alter table app.records enable row level security;
alter table app.records force row level security;
alter table app.media   enable row level security;
alter table app.media   force row level security;

-- Владелец задаётся API на время транзакции: set_config('gym.owner', <uuid>, true).
create policy own_records on app.records for all to gymapi
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy own_media on app.media for all to gymapi
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

grant select, insert, update on app.records to gymapi;   -- удаление только надгробием
grant select, insert, delete on app.media to gymapi;

-- Сессии: сведения для списка устройств и отзыва.
alter table auth.sessions add column if not exists created_at timestamptz not null default now();
alter table auth.sessions add column if not exists seen_at    timestamptz not null default now();
alter table auth.sessions add column if not exists agent      text;
alter table auth.sessions alter column owner set not null;
create index if not exists sessions_owner on auth.sessions (owner);
create index if not exists sessions_expires on auth.sessions (expires);
grant update (expires, seen_at) on auth.sessions to gymapi;
alter table auth.users add column if not exists name text;
grant update (name) on auth.users to gymapi;

-- Перенос существующих документов. Тренировки → kind=workout, настройки → pref/legacy
-- (клиент новой версии при первом входе раскладывает legacy-настройки по типам).
insert into app.records (owner_id, kind, id, rev, data, last_mid, updated_at)
select owner_id,
       case when record_key = '@settings' then 'pref' else 'workout' end,
       case when record_key = '@settings' then 'legacy-v3'
            else 'v3-' || md5(record_key) end,
       1,
       case when payload is null then null
            when record_key = '@settings' then payload
            else jsonb_build_object('legacy', payload, 'legacyKey', record_key) end,
       gen_random_uuid(), updated_at
from public.gym_account_records
on conflict do nothing;

-- Аналитические представления для SQL-доступа и будущих клиентов (данные остаются в jsonb).
create view app.workouts with (security_invoker = true) as
select owner_id, id, rev, updated_at,
       (data->>'date')::date as date, data->>'name' as name, data->>'planId' as plan_id,
       (data->>'finished')::boolean as finished,
       to_timestamp((data->>'startedAt')::double precision / 1000) as started_at,
       to_timestamp((data->>'endedAt')::double precision / 1000) as ended_at
from app.records where kind = 'workout' and data is not null and data ? 'date';

create view app.sets with (security_invoker = true) as
select r.owner_id, r.id as workout_id, (r.data->>'date')::date as date,
       i.ord as item_no, i.item->>'exerciseId' as exercise_id, i.item->>'name' as exercise,
       s.ord as set_no, coalesce(s.row->>'kind','work') as kind,
       (s.row->>'weight')::numeric as weight, (s.row->>'reps')::numeric as reps,
       (s.row->>'rir')::numeric as rir, (s.row->>'seconds')::numeric as seconds,
       coalesce((s.row->>'done')::boolean, false) as done
from app.records r
cross join lateral jsonb_array_elements(r.data->'items') with ordinality i(item, ord)
cross join lateral jsonb_array_elements(i.item->'sets') with ordinality s(row, ord)
where r.kind = 'workout' and r.data is not null and jsonb_typeof(r.data->'items') = 'array';

grant select on app.workouts, app.sets to gymapi;

-- Удаление собственного аккаунта: у gymapi нет прямого delete на auth.users.
create function auth.delete_user(target uuid) returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = target;
$$;
revoke all on function auth.delete_user(uuid) from public;
grant execute on function auth.delete_user(uuid) to gymapi;
