import type { SqlDb } from './db';
import { MIGRATION_V3 } from './migration-v3';

// Numbered, additive migrations. The applied version lives in PRAGMA user_version
// (PLAN.md "Offline data model"). Never edit a shipped migration — add a new one.

export interface Migration {
  version: number;
  statements: string[];
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE cards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        holder_name TEXT NOT NULL,
        last4 TEXT NOT NULL UNIQUE CHECK (length(last4) = 4 AND last4 GLOB '[0-9][0-9][0-9][0-9]'),
        colour TEXT NOT NULL,
        track_splitwise INTEGER NOT NULL DEFAULT 1,
        splitwise_friend_id TEXT,
        created_at INTEGER NOT NULL
      )`,
      `CREATE TABLE raw_sms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        android_sms_id TEXT UNIQUE,
        sender TEXT,
        body TEXT NOT NULL,
        body_hash TEXT NOT NULL,
        sent_at INTEGER,
        received_at INTEGER NOT NULL,
        parse_status TEXT NOT NULL CHECK (parse_status IN ('parsed', 'review', 'ignored')),
        source TEXT NOT NULL CHECK (source IN ('live', 'scan', 'manual')),
        review_state TEXT CHECK (review_state IN ('open', 'resolved', 'dismissed')),
        review_reason TEXT,
        review_last4 TEXT,
        review_amount_paisa INTEGER,
        review_currency TEXT,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX raw_sms_body_hash ON raw_sms (body_hash)`,
      `CREATE INDEX raw_sms_review ON raw_sms (parse_status, review_state)`,
      `CREATE TABLE transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        card_id INTEGER NOT NULL REFERENCES cards (id) ON DELETE RESTRICT,
        last4 TEXT NOT NULL,
        amount_paisa INTEGER NOT NULL,
        owed_paisa INTEGER NOT NULL,
        currency TEXT NOT NULL DEFAULT 'PKR',
        merchant_raw TEXT NOT NULL,
        merchant_display TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'other',
        city TEXT,
        country TEXT,
        txn_date TEXT NOT NULL,
        received_at INTEGER NOT NULL,
        remaining_limit_paisa INTEGER,
        raw_sms_id INTEGER REFERENCES raw_sms (id),
        dedupe_hash TEXT NOT NULL UNIQUE,
        origin TEXT NOT NULL CHECK (origin IN ('sms', 'manual')),
        splitwise_status TEXT NOT NULL CHECK (splitwise_status IN ('pending', 'added', 'personal')),
        splitwise_expense_id TEXT,
        note TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX transactions_card_date ON transactions (card_id, txn_date)`,
      `CREATE INDEX transactions_received ON transactions (received_at)`,
      `CREATE INDEX transactions_status ON transactions (splitwise_status)`,
      `CREATE TABLE merchant_aliases (
        merchant_raw TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        category TEXT
      )`,
      `CREATE TABLE gaps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        from_txn_id INTEGER NOT NULL,
        to_txn_id INTEGER NOT NULL,
        amount_paisa INTEGER NOT NULL,
        expected_paisa INTEGER NOT NULL,
        actual_paisa INTEGER NOT NULL,
        direction TEXT NOT NULL CHECK (direction IN ('missing', 'limit_up')),
        resolution TEXT NOT NULL CHECK (resolution IN ('open', 'manual_txn', 'payment', 'fee', 'refund', 'dismissed')),
        resolved_txn_id INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (from_txn_id, to_txn_id)
      )`,
      `CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )`,
    ],
  },
  {
    // Phase 4: "Settle cycle" — what the holder paid for a card's cycle. One row
    // per card per cycle; its presence locks that cycle's statuses and amounts.
    version: 2,
    statements: [
      `CREATE TABLE settlements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        card_id INTEGER NOT NULL REFERENCES cards (id) ON DELETE CASCADE,
        cycle_end TEXT NOT NULL,
        owed_paisa INTEGER NOT NULL,
        received_paisa INTEGER NOT NULL,
        received_on TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (card_id, cycle_end)
      )`,
    ],
  },
  // v2 phase 1 (PLAN-v2.md): banks, card accounts and the cloud-sync outbox.
  MIGRATION_V3,
];

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

export async function currentVersion(db: SqlDb): Promise<number> {
  const rows = await db.query<{ user_version: number }>('PRAGMA user_version');
  return Number(rows[0]?.user_version ?? 0);
}

/** Apply every migration newer than the database, each in its own transaction. */
export async function migrate(db: SqlDb, migrations: Migration[] = MIGRATIONS): Promise<number> {
  let version = await currentVersion(db);
  for (const m of migrations) {
    if (m.version <= version) {
      continue;
    }
    await db.transaction(async () => {
      for (const sql of m.statements) {
        await db.run(sql);
      }
      // PRAGMA cannot take a bound parameter; the version is a number we own.
      await db.run(`PRAGMA user_version = ${Number(m.version)}`);
    });
    version = m.version;
  }
  return version;
}
