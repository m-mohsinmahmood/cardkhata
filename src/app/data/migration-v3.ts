import type { Migration } from './migrations';

// Schema v3 — v2 phase 1 (PLAN-v2.md "Data model changes from v1").
//
// * banks + card_accounts. A card belongs to a card account (one limit, one bill;
//   primary + supplementary cards). Existing v1 cards become one BOP credit
//   account, using the v1 statement day.
// * Every synced row gets a client-generated uuid and an updated_at (ms). The
//   server keys rows by uuid; local integer ids stay, so v1 code is unchanged.
// * sync_outbox: what still has to reach the server. Triggers fill it on every
//   insert, update and delete, so no v1 write path needs to know about sync.
//   While a pull is being applied (sync_meta.applying = 1) they stay quiet.
// * cloud_session and sync_state: the signed-in account and sync cursors. Their
//   own tables, so they never end up in a backup file (backups copy `settings`).
//
// Raw SMS stays device-only: raw_sms is not synced (PLAN-v2.md).

/** A random RFC 4122 v4 uuid, in SQL. */
export const SQL_UUID = `lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))`;

/** Wall-clock milliseconds since the epoch, in SQL. */
export const SQL_NOW_MS = `CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)`;

/** Local tables that sync, parents before children, and how a row is located. */
export const SYNCED_TABLES = [
  { table: 'card_accounts', key: 'id' },
  { table: 'cards', key: 'id' },
  { table: 'transactions', key: 'id' },
  { table: 'merchant_aliases', key: 'merchant_raw' },
  { table: 'settlements', key: 'id' },
  { table: 'gaps', key: 'id' },
] as const;

export type SyncedTable = (typeof SYNCED_TABLES)[number]['table'];

/** Launch banks (PLAN-v2.md); the server's `banks` catalogue has the same ids. */
export const BANKS: readonly { id: string; name: string; shortName: string }[] = [
  { id: 'bop', name: 'The Bank of Punjab', shortName: 'BOP' },
  { id: 'hbl', name: 'HBL', shortName: 'HBL' },
  { id: 'askari', name: 'Askari Bank', shortName: 'Askari' },
  { id: 'meezan', name: 'Meezan Bank', shortName: 'Meezan' },
  { id: 'ubl', name: 'UBL', shortName: 'UBL' },
  { id: 'mcb', name: 'MCB Bank', shortName: 'MCB' },
  { id: 'alfalah', name: 'Bank Alfalah', shortName: 'Alfalah' },
];

const QUIET = '(SELECT applying FROM sync_meta WHERE id = 1) = 0';

// Inside a trigger, INSERT OR REPLACE would take the outer statement's conflict
// policy (an upsert's ABORT), so an outbox entry is replaced by delete + insert.
function enqueue(table: string, uuid: string, op: 'upsert' | 'delete', from = ''): string {
  return `DELETE FROM sync_outbox WHERE table_name = '${table}' AND row_uuid = ${uuid};
      INSERT INTO sync_outbox (table_name, row_uuid, op, queued_at)
        SELECT '${table}', ${uuid}, '${op}', ${SQL_NOW_MS} ${from};`;
}

function syncTriggers(table: string, key: string): string[] {
  const where = `${key} = NEW.${key}`;
  const uuidOfNew = `(SELECT uuid FROM ${table} WHERE ${where})`;
  const enqueueNew = enqueue(table, uuidOfNew, 'upsert', `WHERE ${uuidOfNew} IS NOT NULL`);
  return [
    // New rows get a uuid and, if the write didn't set one, an updated_at. A row
    // that already has both (restoring a backup) is left exactly as written.
    `CREATE TRIGGER ${table}_sync_insert AFTER INSERT ON ${table} WHEN ${QUIET}
    BEGIN
      UPDATE ${table} SET uuid = COALESCE(uuid, ${SQL_UUID}),
        updated_at = CASE WHEN updated_at = 0 THEN ${SQL_NOW_MS} ELSE updated_at END
        WHERE ${where} AND (uuid IS NULL OR updated_at = 0);
      ${enqueueNew}
    END`,
    // Stamp updated_at when the write didn't (several v1 updates don't). The
    // insert trigger's own uuid assignment (OLD.uuid IS NULL) is not a user edit.
    `CREATE TRIGGER ${table}_sync_update AFTER UPDATE ON ${table} WHEN ${QUIET}
    BEGIN
      UPDATE ${table} SET updated_at = ${SQL_NOW_MS}
        WHERE ${where} AND OLD.uuid IS NOT NULL AND NEW.updated_at = OLD.updated_at;
      ${enqueueNew}
    END`,
    `CREATE TRIGGER ${table}_sync_delete AFTER DELETE ON ${table} WHEN ${QUIET} AND OLD.uuid IS NOT NULL
    BEGIN
      ${enqueue(table, 'OLD.uuid', 'delete')}
    END`,
  ];
}

function statements(): string[] {
  const s: string[] = [
    `CREATE TABLE banks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      short_name TEXT NOT NULL
    )`,
    ...BANKS.map((b) => `INSERT INTO banks (id, name, short_name) VALUES ('${b.id}', '${b.name}', '${b.shortName}')`),
    `CREATE TABLE card_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT,
      bank_id TEXT NOT NULL REFERENCES banks (id),
      type TEXT NOT NULL CHECK (type IN ('credit', 'debit')),
      nickname TEXT,
      credit_limit_paisa INTEGER,
      statement_day INTEGER CHECK (statement_day BETWEEN 1 AND 31),
      due_day INTEGER CHECK (due_day BETWEEN 1 AND 31),
      due_offset_days INTEGER,
      reminder_offsets TEXT NOT NULL DEFAULT '[3,2,0]',
      splitwise_tracking INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL DEFAULT 0
    )`,
    `ALTER TABLE cards ADD COLUMN card_account_id INTEGER REFERENCES card_accounts (id)`,
    `ALTER TABLE cards ADD COLUMN is_primary INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE cards ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE merchant_aliases ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE settlements ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0`,
    ...['cards', 'transactions', 'merchant_aliases', 'settlements', 'gaps'].map(
      (t) => `ALTER TABLE ${t} ADD COLUMN uuid TEXT`,
    ),
    ...SYNCED_TABLES.map(({ table }) => `CREATE UNIQUE INDEX ${table}_uuid ON ${table} (uuid)`),
    `CREATE INDEX cards_account ON cards (card_account_id)`,
    `CREATE TABLE sync_outbox (
      table_name TEXT NOT NULL,
      row_uuid TEXT NOT NULL,
      op TEXT NOT NULL CHECK (op IN ('upsert', 'delete')),
      queued_at INTEGER NOT NULL,
      PRIMARY KEY (table_name, row_uuid)
    )`,
    `CREATE TABLE sync_meta (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      applying INTEGER NOT NULL DEFAULT 0
    )`,
    `INSERT INTO sync_meta (id, applying) VALUES (1, 0)`,
    // Sync cursors and which cloud account this device's data belongs to.
    `CREATE TABLE sync_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`,
    `CREATE TABLE cloud_session (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      user_id TEXT NOT NULL,
      email TEXT,
      access_token TEXT NOT NULL,
      refresh_token TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    )`,

    // ---- v1 data → v2 ----
    // The v1 cards share one limit: one BOP credit card account holds them all.
    `INSERT INTO card_accounts (bank_id, type, statement_day, splitwise_tracking, created_at, updated_at)
      SELECT 'bop', 'credit',
        COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'statement_day'), 22),
        1, MIN(created_at), MIN(created_at)
      FROM cards HAVING COUNT(*) > 0`,
    `UPDATE cards SET card_account_id = (SELECT MIN(id) FROM card_accounts)`,
    `UPDATE cards SET updated_at = created_at`,
    `UPDATE settlements SET updated_at = created_at`,
    `UPDATE merchant_aliases SET updated_at = ${SQL_NOW_MS}`,
    ...SYNCED_TABLES.map(({ table }) => `UPDATE ${table} SET uuid = ${SQL_UUID} WHERE uuid IS NULL`),
    // Everything that exists today has to reach the server on first sign-in.
    ...SYNCED_TABLES.map(
      ({ table }) =>
        `INSERT INTO sync_outbox (table_name, row_uuid, op, queued_at) SELECT '${table}', uuid, 'upsert', ${SQL_NOW_MS} FROM ${table}`,
    ),
  ];

  // A card saved without an account (v1 code paths, restoring a v1 backup)
  // joins the first account, created as BOP credit if there is none yet.
  s.push(`CREATE TRIGGER cards_default_account AFTER INSERT ON cards WHEN NEW.card_account_id IS NULL
    BEGIN
      INSERT INTO card_accounts (bank_id, type, statement_day, splitwise_tracking, created_at)
        SELECT 'bop', 'credit',
          COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'statement_day'), 22),
          1, ${SQL_NOW_MS}
        WHERE NOT EXISTS (SELECT 1 FROM card_accounts);
      UPDATE cards SET card_account_id = (SELECT MIN(id) FROM card_accounts) WHERE id = NEW.id;
    END`);

  for (const { table, key } of SYNCED_TABLES) {
    s.push(...syncTriggers(table, key));
  }
  return s;
}

export const MIGRATION_V3: Migration = { version: 3, statements: statements() };
