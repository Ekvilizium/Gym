-- Use only in the isolated test cluster.
insert into auth.users (id,google_sub,email) values
  ('11111111-1111-4111-8111-111111111111','a','a@example.invalid'),
  ('22222222-2222-4222-8222-222222222222','b','b@example.invalid');
set role authenticated;
select set_config('gym.owner','11111111-1111-4111-8111-111111111111',false);

do $$
declare
  mutation uuid := '00000000-0000-4000-8000-000000000001';
  workout jsonb := '[{"key":"2026-12-12|base|d0","revision":0,"value":{"date":"2026-12-12","ex":[]}}]';
begin
  if public.gym_apply_account_patch(mutation,workout)->>'status' <> 'applied' then
    raise exception 'First mutation not applied';
  end if;
  if public.gym_apply_account_patch(mutation,workout)->>'status' <> 'applied' then
    raise exception 'Mutation replay did not return the applied status';
  end if;
  if public.gym_apply_account_patch(
    '00000000-0000-4000-8000-000000000002',
    '[{"key":"@settings","revision":0,"value":{"body":[]}},{"key":"2026-12-12|base|d0","revision":0,"value":null}]'
  )->>'status' <> 'conflict' then
    raise exception 'A stale write was accepted';
  end if;
  begin
    update public.gym_account_records set revision=99;
    raise exception 'Direct writes are possible';
  exception when insufficient_privilege then null;
  end;
end;
$$;

do $$
begin
  if public.gym_read_account()->'2026-12-12|base|d0'->>'revision' is distinct from '1' then
    raise exception 'Mutation replay was not idempotent';
  end if;
  if public.gym_read_account() ? '@settings' then
    raise exception 'A stale write partially applied';
  end if;
end;
$$;

select set_config('gym.owner','22222222-2222-4222-8222-222222222222',false);
do $$
begin
  if public.gym_read_account() <> '{}'::jsonb or exists(select 1 from public.gym_account_records) then
    raise exception 'Account B can read account A';
  end if;
  if public.gym_apply_account_patch(
    '00000000-0000-4000-8000-000000000001',
    '[{"key":"2026-12-12|base|d0","revision":0,"value":{"date":"2026-12-12","name":"B"}}]'
  )->>'status' <> 'applied' then
    raise exception 'Idempotency keys are shared across accounts';
  end if;
  begin
    perform public.gym_apply_account_patch(
      '00000000-0000-4000-8000-000000000004',
      '[{"key":"@settings","revision":0,"value":{"progressPhotos":[]}}]'
    );
    raise exception 'Photo upload was accepted through the diary endpoint';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

select set_config('gym.owner','11111111-1111-4111-8111-111111111111',false);
do $$
begin
  if public.gym_read_account()->'2026-12-12|base|d0'->'value' ? 'name' then
    raise exception 'Account B overwrote account A';
  end if;
  if public.gym_apply_account_patch(
    '00000000-0000-4000-8000-000000000003','[{"key":"2026-12-12|base|d0","revision":1,"value":null}]'
  )->>'status' <> 'applied' then
    raise exception 'Deletion was not applied';
  end if;
end;
$$;

do $$
begin
  if public.gym_read_account()->'2026-12-12|base|d0'->'value' is distinct from 'null'::jsonb
    or public.gym_read_account()->'2026-12-12|base|d0'->>'revision' is distinct from '2' then
    raise exception 'Deletion did not leave a revision tombstone';
  end if;
end;
$$;

set role anon;
select set_config('gym.owner','',false);
do $$
begin
  begin
    perform public.gym_read_account();
    raise exception 'Anonymous read was accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.gym_apply_account_patch('00000000-0000-4000-8000-000000000005','[]');
    raise exception 'Anonymous write was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
