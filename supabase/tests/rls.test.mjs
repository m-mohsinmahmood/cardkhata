// v2 phase 1 gate: two users can't see or touch each other's data.
// Runs every migration in supabase/migrations against PGlite (real Postgres,
// in WASM) on top of a minimal Supabase stub, then acts as different users.
//
//   npm run test:db

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { before, describe, test } from 'node:test';

import { PGlite } from '@electric-sql/pglite';

const ROOT = new URL('..', import.meta.url).pathname;
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const ACC_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const CARD_A = 'aaaaaaaa-0000-4000-8000-000000000002';
const TXN_A = 'aaaaaaaa-0000-4000-8000-000000000003';
const BILL_A = 'aaaaaaaa-0000-4000-8000-000000000004';
const ACC_B = 'bbbbbbbb-0000-4000-8000-000000000001';

const USER_TABLES = [
  'card_accounts', 'cards', 'transactions', 'merchant_rules', 'gaps', 'settlements',
  'statements', 'statement_lines', 'bills', 'reminders', 'devices', 'subscriptions',
];

let db;

/** Run `fn` as a signed-in user (role authenticated, JWT subject = id), or as anon. */
async function as(userId, fn) {
  await db.exec(userId ? 'set role authenticated' : 'set role anon');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId ?? '']);
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}

const rows = async (sql, params) => (await db.query(sql, params)).rows;

before(async () => {
  db = new PGlite();
  await db.exec(readFileSync(join(ROOT, 'tests/supabase-stub.sql'), 'utf8'));
  const dir = join(ROOT, 'migrations');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(dir, file), 'utf8'));
  }
  // Sign-up creates the public.users row by trigger.
  await db.exec(`insert into auth.users (id, email) values ('${A}', 'a@example.test'), ('${B}', 'b@example.test')`);

  await as(A, async () => {
    await db.query(
      `insert into card_accounts (id, user_id, bank_id, type, statement_day, updated_at) values ($1, $2, 'bop', 'credit', 22, 1000)`,
      [ACC_A, A],
    );
    await db.query(
      `insert into cards (id, user_id, card_account_id, last4, holder_name, colour, updated_at)
       values ($1, $2, $3, '7855', 'Card 7855', 'teal', 1000)`,
      [CARD_A, A, ACC_A],
    );
    await db.query(
      `insert into transactions (id, user_id, card_account_id, card_id, last4, amount_paisa, owed_paisa, merchant_raw,
         merchant_display, txn_date, received_at, dedupe_hash, source, splitwise_status, updated_at)
       values ($1, $2, $3, $4, '7855', 298140, 298140, 'SMASH BURGERS FRIES', 'Smash Burgers Fries', '2026-10-29',
         1761751800000, 'sms:abc', 'sms', 'pending', 1000)`,
      [TXN_A, A, ACC_A, CARD_A],
    );
    await db.query(
      `insert into bills (id, user_id, card_account_id, due_date, total_due_paisa, updated_at) values ($1, $2, $3, '2026-12-25', 4230000, 1000)`,
      [BILL_A, A, ACC_A],
    );
    await db.query(
      `insert into merchant_rules (id, user_id, merchant_raw, display_name, updated_at)
       values (gen_random_uuid(), $1, 'HEALTH ZONE PLUS PHA', 'Health Zone Pharmacy', 1000)`,
      [A],
    );
  });
  await as(B, () =>
    db.query(`insert into card_accounts (id, user_id, bank_id, type) values ($1, $2, 'hbl', 'debit')`, [ACC_B, B]),
  );
});

describe('row-level security', () => {
  test('each user sees only their own rows in every user table', async () => {
    for (const t of USER_TABLES) {
      const seen = await as(B, () => rows(`select user_id from ${t}`));
      assert.ok(
        seen.every((r) => r.user_id === B),
        `${t}: B saw someone else's row`,
      );
    }
    const mine = await as(A, () => rows('select id from transactions'));
    assert.deepEqual(mine.map((r) => r.id), [TXN_A]);
    assert.deepEqual((await as(B, () => rows('select id from card_accounts'))).map((r) => r.id), [ACC_B]);
  });

  test('users see only their own profile', async () => {
    assert.deepEqual((await as(B, () => rows('select id from users'))).map((r) => r.id), [B]);
  });

  test("a user can't insert rows owned by someone else", async () => {
    await assert.rejects(
      as(B, () =>
        db.query(`insert into card_accounts (id, user_id, bank_id, type) values (gen_random_uuid(), $1, 'bop', 'credit')`, [A]),
      ),
      /row-level security/,
    );
  });

  test("a user can't attach their row to someone else's parent row", async () => {
    await assert.rejects(
      as(B, () =>
        db.query(
          `insert into cards (id, user_id, card_account_id, last4, holder_name, colour) values (gen_random_uuid(), $1, $2, '1234', 'x', 'teal')`,
          [B, ACC_A],
        ),
      ),
      /foreign key/,
    );
  });

  test("a user can't update someone else's rows", async () => {
    const res = await as(B, () =>
      db.query(`update transactions set note = 'hacked', updated_at = 9999999999999 where id = $1`, [TXN_A]),
    );
    assert.equal(res.affectedRows, 0);
    assert.equal((await rows('select note from transactions where id = $1', [TXN_A]))[0].note, null);
  });

  test("a user can't move their row to another user", async () => {
    await as(A, () => db.query(`update transactions set user_id = $1, updated_at = 2000 where id = $2`, [B, TXN_A]));
    assert.equal((await rows('select user_id from transactions where id = $1', [TXN_A]))[0].user_id, A);
  });

  test('signed-out (anon) requests read nothing', async () => {
    for (const t of [...USER_TABLES, 'users', 'banks', 'categories']) {
      await assert.rejects(as(null, () => rows(`select * from ${t}`)), /permission denied/, t);
    }
  });

  test('no hard deletes; deletes are soft', async () => {
    await assert.rejects(as(A, () => db.query('delete from transactions where id = $1', [TXN_A])), /permission denied/);
  });

  test("users can't change their plan or grant themselves a subscription", async () => {
    await assert.rejects(as(B, () => db.query(`update users set plan = 'pro' where id = $1`, [B])), /permission denied/);
    await assert.rejects(
      as(B, () => db.query(`insert into subscriptions (user_id, plan, store, status) values ($1, 'pro', 'web', 'active')`, [B])),
      /permission denied/,
    );
    await as(B, () => db.query(`update users set name = 'Bee', time_zone = 'Asia/Karachi' where id = $1`, [B]));
    assert.equal((await rows('select name from users where id = $1', [B]))[0].name, 'Bee');
  });

  test('catalogues are readable but not writable', async () => {
    const banks = await as(B, () => rows('select id from banks order by id'));
    assert.deepEqual(banks.map((r) => r.id), ['alfalah', 'askari', 'bop', 'hbl', 'mcb', 'meezan', 'ubl']);
    assert.equal((await as(B, () => rows('select id from categories where user_id is null'))).length, 10);
    await assert.rejects(as(B, () => db.query(`insert into banks (id, name, short_name) values ('x', 'X', 'X')`)), /permission denied/);
  });

  test("other users' merchant rules stay private", async () => {
    assert.equal((await as(B, () => rows('select * from merchant_rules'))).length, 0);
    assert.equal((await as(A, () => rows('select * from merchant_rules'))).length, 1);
  });
});

describe('sync rules', () => {
  test('last write wins: an older update is ignored, a newer one applies', async () => {
    const before = (await rows('select synced_at from transactions where id = $1', [TXN_A]))[0].synced_at;
    await as(A, () => db.query(`update transactions set splitwise_status = 'added', updated_at = 5000 where id = $1`, [TXN_A]));
    await as(A, () => db.query(`update transactions set splitwise_status = 'personal', updated_at = 4000 where id = $1`, [TXN_A]));
    const after = (await rows('select splitwise_status, updated_at, synced_at from transactions where id = $1', [TXN_A]))[0];
    assert.equal(after.splitwise_status, 'added');
    assert.equal(Number(after.updated_at), 5000);
    assert.ok(after.synced_at > before, 'synced_at moves so devices re-pull the winner');
  });

  test('bills: paid always wins', async () => {
    await as(A, () =>
      db.query(`update bills set status = 'paid', paid_paisa = 4230000, paid_at = 6000, updated_at = 6000 where id = $1`, [BILL_A]),
    );
    await as(A, () => db.query(`update bills set status = 'unpaid', paid_paisa = null, updated_at = 7000 where id = $1`, [BILL_A]));
    const bill = (await rows('select status, paid_paisa from bills where id = $1', [BILL_A]))[0];
    assert.equal(bill.status, 'paid');
    assert.equal(Number(bill.paid_paisa), 4230000);
  });

  test('a charge is stored once per user; a soft-deleted one can come back', async () => {
    const insert = () =>
      as(A, () =>
        db.query(
          `insert into transactions (id, user_id, card_account_id, card_id, last4, amount_paisa, owed_paisa, merchant_raw,
             merchant_display, txn_date, received_at, dedupe_hash, source, splitwise_status)
           values (gen_random_uuid(), $1, $2, $3, '7855', 298140, 298140, 'SMASH BURGERS FRIES', 'Smash Burgers Fries',
             '2026-10-29', 1761751800000, 'sms:abc', 'sms', 'pending')`,
          [A, ACC_A, CARD_A],
        ),
      );
    await assert.rejects(insert(), /duplicate key/);
    await as(A, () => db.query(`update transactions set deleted_at = 8000, updated_at = 8000 where id = $1`, [TXN_A]));
    await insert();
  });

  test("soft_delete marks your own rows deleted and can't touch anyone else's", async () => {
    const acc = 'aaaaaaaa-0000-4000-8000-0000000000aa';
    await as(A, () =>
      db.query(`insert into card_accounts (id, user_id, bank_id, type, updated_at) values ($1, $2, 'ubl', 'debit', 100)`, [acc, A]),
    );
    await as(B, () => db.query(`select soft_delete('card_accounts', $1::uuid[], $2::bigint[])`, [[acc], [200]]));
    assert.equal((await rows('select deleted_at from card_accounts where id = $1', [acc]))[0].deleted_at, null);
    // An older delete than the stored edit is ignored (last write wins).
    await as(A, () => db.query(`select soft_delete('card_accounts', $1::uuid[], $2::bigint[])`, [[acc], [50]]));
    assert.equal((await rows('select deleted_at from card_accounts where id = $1', [acc]))[0].deleted_at, null);
    await as(A, () => db.query(`select soft_delete('card_accounts', $1::uuid[], $2::bigint[])`, [[acc], [300]]));
    assert.equal(Number((await rows('select deleted_at from card_accounts where id = $1', [acc]))[0].deleted_at), 300);
    await assert.rejects(
      as(A, () => db.query(`select soft_delete('users', $1::uuid[], $2::bigint[])`, [[A], [1]])),
      /not a synced table/,
    );
    await assert.rejects(as(null, () => db.query(`select soft_delete('cards', '{}', '{}')`)), /permission denied/);
  });

  test('money columns are integers (bigint), never floats', async () => {
    const cols = await rows(
      `select table_name, column_name, data_type from information_schema.columns
       where table_schema = 'public' and column_name like '%paisa%'`,
    );
    assert.ok(cols.length >= 10);
    for (const c of cols) {
      assert.equal(c.data_type, 'bigint', `${c.table_name}.${c.column_name}`);
    }
  });
});
