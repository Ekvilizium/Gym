import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('cloud migration prevents cross-user access, stale writes and photo uploads', async () => {
  const db = new PGlite();
  const a = '11111111-1111-4111-8111-111111111111';
  const b = '22222222-2222-4222-8222-222222222222';
  try {
    await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$; GRANT USAGE ON SCHEMA auth TO authenticated, anon;");
    const migration = await readFile('supabase/schema.sql', 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    await db.query('INSERT INTO auth.users VALUES ($1), ($2)', [a, b]);
    await db.exec('SET ROLE authenticated');
    const as = (user: string) => db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user]);
    const save = async (user: string, revision: number) => {
      const snapshot = { format: 'gym-native-v1', photos: ['private'] };
      const reply = await db.query<{ revision: string | number | null }>('SELECT public.gym_save_native_snapshot($1,$2,$3) AS revision', [user, revision, JSON.stringify(snapshot)]);
      return reply.rows[0].revision;
    };
    await as(a);
    assert.equal(Number(await save(a, 0)), 1);
    assert.equal(await save(a, 0), null);
    assert.equal(Number(await save(a, 1)), 2);
    assert.equal(await save(a, 1), null);
    const record = await db.query<{ payload: unknown }>('SELECT payload FROM public.gym_native_snapshots');
    assert.deepEqual(record.rows[0].payload, { format: 'gym-native-v1', photos: [] });
    await as(b);
    assert.equal((await db.query('SELECT * FROM public.gym_native_snapshots')).rows.length, 0);
    await assert.rejects(save(a, 2), /Sign in to this account first/);
    await assert.rejects(db.query('SELECT public.gym_delete_native_account($1)', [a]), /Sign in to this account first/);
    assert.equal(Number(await save(b, 0)), 1);
    await db.query('SELECT public.gym_delete_native_account($1)', [b]);
    assert.equal((await db.query('SELECT * FROM public.gym_native_snapshots')).rows.length, 0);
    await as(a);
    assert.equal((await db.query('SELECT * FROM public.gym_native_snapshots')).rows.length, 1);
    await db.exec('RESET ROLE; SET ROLE anon');
    await assert.rejects(db.query('SELECT * FROM public.gym_native_snapshots'), /permission denied/);
    await assert.rejects(db.query('SELECT public.gym_delete_native_account($1)', [a]), /permission denied/);
  } finally {
    await db.close();
  }
});
