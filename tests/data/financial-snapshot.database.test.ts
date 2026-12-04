import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';

test('the ledger snapshot preserves large histories and enforces caller identity', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
      grant usage on schema auth to authenticated;
    `);
    for (const migration of [
      '0001_init.sql',
      '20261119114901_transaction_money_links.sql',
      '20261204095023_financial_snapshot.sql',
    ]) {
      await db.exec(await readFile(new URL(`../../supabase/migrations/${migration}`, import.meta.url), 'utf8'));
    }
    await db.exec(`
      grant select on all tables in schema public to authenticated;
      insert into auth.users values ('${owner}'), ('${other}');
      insert into profiles (id, name) values ('${owner}', 'Owner'), ('${other}', 'Other');
      insert into transactions(id,user_id,type,amount,description,date,source)
        select 'txn_' || i, '${owner}', 'EXPENSE', 100, 'Test', '2026-12-01', 'manual'
        from generate_series(1, 1251) i;
      insert into transactions(id,user_id,type,amount,description,date,source)
        values ('foreign', '${other}', 'INCOME', 700, 'Other', '2026-12-01', 'manual');
      insert into transaction_contexts(transaction_id,user_id,type,value)
        values ('txn_1', '${owner}', 'OCCASION', 'work');
      set role authenticated;
    `);

    const load = async () => (await db.query<{snapshot: {
      profile: {id: string};
      transactions: {id: string}[];
      transaction_contexts: {transaction_id: string}[];
    } | null}>('select public.financial_snapshot() as snapshot')).rows[0]?.snapshot;

    assert.equal(await load(), null);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [owner]);
    const mine = await load();
    assert.equal(mine?.profile.id, owner);
    assert.equal(mine?.transactions.length, 1251);
    assert(mine?.transactions.every(row => row.id.startsWith('txn_')));
    assert.equal(mine?.transaction_contexts[0]?.transaction_id, 'txn_1');

    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [other]);
    assert.deepEqual((await load())?.transactions.map(row => row.id), ['foreign']);
    await db.exec('reset role; set role anon');
    await assert.rejects(load(), /permission denied/);
  } finally {
    await db.close();
  }
});
