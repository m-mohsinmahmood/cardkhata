import type { SqlDb, SqlValue } from '../data/db';
import { SCHEMA_VERSION } from '../data/migrations';
import type { Card, Txn } from './models';
import { formatPaisa } from './money';

// Backup and restore (PLAN.md "What the original plan was missing": an offline
// database dies with a lost phone). JSON holds every table; CSV is a readable
// export of the transactions for a spreadsheet.

export const BACKUP_FORMAT = 'cardkhata-backup';

/** Parents before children, so foreign keys hold while restoring. */
const TABLES = [
  'card_accounts',
  'cards',
  'raw_sms',
  'merchant_aliases',
  'settings',
  'transactions',
  'gaps',
  'settlements',
] as const;
type Table = (typeof TABLES)[number];

export interface Backup {
  format: typeof BACKUP_FORMAT;
  schemaVersion: number;
  exportedAt: string;
  tables: Record<Table, Record<string, SqlValue>[]>;
}

export async function exportBackup(db: SqlDb, now: Date = new Date()): Promise<Backup> {
  const tables = {} as Backup['tables'];
  for (const t of TABLES) {
    tables[t] = await db.query<Record<string, SqlValue>>(`SELECT * FROM ${t} ORDER BY rowid`);
  }
  return { format: BACKUP_FORMAT, schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString(), tables };
}

export class BackupError extends Error {}

function validate(data: unknown): Backup {
  const b = data as Partial<Backup> | null;
  if (!b || typeof b !== 'object' || b.format !== BACKUP_FORMAT) {
    throw new BackupError('This is not a CardKhata backup file.');
  }
  if (typeof b.schemaVersion !== 'number' || b.schemaVersion > SCHEMA_VERSION) {
    throw new BackupError('This backup comes from a newer version of CardKhata. Update the app first.');
  }
  if (!b.tables || typeof b.tables !== 'object') {
    throw new BackupError('The backup has no data.');
  }
  for (const t of TABLES) {
    const rows = (b.tables as Record<string, unknown>)[t];
    // Tables added in later schema versions may be absent from older backups.
    if (rows !== undefined && !Array.isArray(rows)) {
      throw new BackupError(`The backup's ${t} data is damaged.`);
    }
  }
  return b as Backup;
}

/**
 * Replace everything with the backup's contents, atomically: a bad file is
 * rejected before anything is touched, and a failure mid-way rolls back.
 */
export async function restoreBackup(db: SqlDb, data: unknown): Promise<Record<Table, number>> {
  const backup = validate(data);
  const counts = {} as Record<Table, number>;
  await db.transaction(async () => {
    for (const t of [...TABLES].reverse()) {
      await db.run(`DELETE FROM ${t}`);
    }
    for (const t of TABLES) {
      const columns = new Set((await db.query<{ name: string }>(`PRAGMA table_info(${t})`)).map((c) => String(c.name)));
      const rows = backup.tables[t] ?? [];
      for (const row of rows) {
        const keys = Object.keys(row).filter((k) => columns.has(k));
        if (keys.length === 0) {
          continue;
        }
        const marks = keys.map(() => '?').join(', ');
        await db.run(
          `INSERT INTO ${t} (${keys.join(', ')}) VALUES (${marks})`,
          keys.map((k) => row[k] ?? null),
        );
      }
      counts[t] = rows.length;
    }
  });
  return counts;
}

/** 298140 → "2981.40" (no thousands separator, so spreadsheets read it as a number). */
function plainAmount(paisa: number | null): string {
  return paisa === null ? '' : formatPaisa(paisa).replace(/,/g, '');
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export const CSV_HEADER = [
  'date',
  'card_last4',
  'holder',
  'merchant',
  'bank_merchant_text',
  'city',
  'category',
  'currency',
  'amount',
  'owed',
  'splitwise_status',
  'origin',
  'remaining_limit',
  'note',
];

export function transactionsCsv(txns: readonly Txn[], cards: readonly Card[]): string {
  const holder = new Map(cards.map((c) => [c.id, c.holderName]));
  const lines = [CSV_HEADER.join(',')];
  const ordered = [...txns].sort((a, b) => a.txnDate.localeCompare(b.txnDate) || a.receivedAt - b.receivedAt);
  for (const t of ordered) {
    lines.push(
      [
        t.txnDate,
        t.last4,
        holder.get(t.cardId) ?? '',
        t.merchantDisplay,
        t.merchantRaw,
        t.city ?? '',
        t.category,
        t.currency,
        plainAmount(t.amountPaisa),
        plainAmount(t.splitwiseStatus === 'personal' ? 0 : t.owedPaisa),
        t.splitwiseStatus,
        t.origin,
        plainAmount(t.remainingLimitPaisa),
        t.note ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\r\n') + '\r\n';
}
