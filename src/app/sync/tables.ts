import type { SqlValue } from '../data/db';
import type { SyncedTable } from '../data/migration-v3';
import { categoryIdFor, localCategoryFor } from './categories';
import type { RemoteRow, RemoteTable } from './transport';

// How each synced table maps between local SQLite rows (integer ids, v1 column
// names) and server rows (uuids, PLAN-v2 column names). Local integer ids never
// leave the device; references travel as the referenced row's uuid.

export type Row = Record<string, SqlValue>;

/** uuid → local id lookups for references in pulled rows. */
export interface Refs {
  accountId(uuid: unknown): Promise<number | null>;
  cardId(uuid: unknown): Promise<number | null>;
  txnId(uuid: unknown): Promise<number | null>;
}

export interface TableSpec {
  local: SyncedTable;
  remote: RemoteTable;
  /** Local key column (where a row is located for updates and deletes). */
  key: 'id' | 'merchant_raw';
  /** SELECT for pushing: the row (aliased x) plus the uuids it references. */
  select: string;
  /** Null when a referenced row is missing, so the row can't be sent. */
  toRemote(r: Row): RemoteRow | null;
  /** Local column values for a pulled row; null when a referenced row isn't on this device. */
  fromRemote(r: RemoteRow, refs: Refs): Promise<Row | null>;
  /** The same row by meaning rather than id (e.g. the same SMS charge), if the table has one. */
  localNaturalKey(values: Row): { where: string; params: SqlValue[] } | null;
  /** The server-side equivalent, used when a push clashes on a unique key. */
  remoteNaturalKey(r: RemoteRow): Record<string, string | number> | null;
}

const n = (v: SqlValue | unknown): number => Number(v);
const nOrNull = (v: SqlValue | unknown): number | null => (v === null || v === undefined ? null : Number(v));
const s = (v: SqlValue | unknown): string => String(v);
const sOrNull = (v: SqlValue | unknown): string | null => (v === null || v === undefined ? null : String(v));
const bool = (v: SqlValue): boolean => Number(v) === 1;
const bit = (v: unknown): number => (v === true || v === 1 ? 1 : 0);

const base = (r: Row): Pick<RemoteRow, 'id' | 'updated_at' | 'deleted_at'> => ({
  id: s(r['uuid']),
  updated_at: n(r['updated_at']),
  deleted_at: null,
});

function parseOffsets(text: SqlValue): number[] {
  try {
    const v: unknown = JSON.parse(String(text));
    return Array.isArray(v) ? v.map(Number).filter(Number.isInteger) : [3, 2, 0];
  } catch {
    return [3, 2, 0];
  }
}

export const TABLE_SPECS: readonly TableSpec[] = [
  {
    local: 'card_accounts',
    remote: 'card_accounts',
    key: 'id',
    select: 'SELECT x.* FROM card_accounts x',
    toRemote: (r) => ({
      ...base(r),
      bank_id: s(r['bank_id']),
      type: s(r['type']),
      nickname: sOrNull(r['nickname']),
      credit_limit_paisa: nOrNull(r['credit_limit_paisa']),
      statement_day: nOrNull(r['statement_day']),
      due_day: nOrNull(r['due_day']),
      due_offset_days: nOrNull(r['due_offset_days']),
      reminder_offsets: parseOffsets(r['reminder_offsets']),
      splitwise_tracking: bool(r['splitwise_tracking']),
      created_at: n(r['created_at']),
    }),
    fromRemote: async (r) => ({
      uuid: r.id,
      bank_id: s(r['bank_id']),
      type: s(r['type']),
      nickname: sOrNull(r['nickname']),
      credit_limit_paisa: nOrNull(r['credit_limit_paisa']),
      statement_day: nOrNull(r['statement_day']),
      due_day: nOrNull(r['due_day']),
      due_offset_days: nOrNull(r['due_offset_days']),
      reminder_offsets: JSON.stringify(Array.isArray(r['reminder_offsets']) ? r['reminder_offsets'] : [3, 2, 0]),
      splitwise_tracking: bit(r['splitwise_tracking']),
      created_at: n(r['created_at']),
      updated_at: n(r.updated_at),
    }),
    localNaturalKey: () => null,
    remoteNaturalKey: () => null,
  },
  {
    local: 'cards',
    remote: 'cards',
    key: 'id',
    select: 'SELECT x.*, a.uuid AS account_uuid FROM cards x LEFT JOIN card_accounts a ON a.id = x.card_account_id',
    toRemote: (r) =>
      r['account_uuid'] === null
        ? null
        : {
            ...base(r),
            card_account_id: s(r['account_uuid']),
            last4: s(r['last4']),
            holder_name: s(r['holder_name']),
            is_primary: bool(r['is_primary']),
            colour: s(r['colour']),
            track_splitwise: bool(r['track_splitwise']),
            created_at: n(r['created_at']),
          },
    fromRemote: async (r, refs) => {
      const account = await refs.accountId(r['card_account_id']);
      return account === null
        ? null
        : {
            uuid: r.id,
            card_account_id: account,
            last4: s(r['last4']),
            holder_name: s(r['holder_name']),
            is_primary: bit(r['is_primary']),
            colour: s(r['colour']),
            track_splitwise: bit(r['track_splitwise']),
            created_at: n(r['created_at']),
            updated_at: n(r.updated_at),
          };
    },
    // v1 allows one card per last 4 on a device.
    localNaturalKey: (v) => ({ where: 'last4 = ?', params: [v['last4']] }),
    remoteNaturalKey: () => null,
  },
  {
    local: 'transactions',
    remote: 'transactions',
    key: 'id',
    select: `SELECT x.*, c.uuid AS card_uuid, a.uuid AS account_uuid FROM transactions x
      JOIN cards c ON c.id = x.card_id LEFT JOIN card_accounts a ON a.id = c.card_account_id`,
    toRemote: (r) =>
      r['account_uuid'] === null || r['card_uuid'] === null
        ? null
        : {
            ...base(r),
            card_account_id: s(r['account_uuid']),
            card_id: s(r['card_uuid']),
            last4: s(r['last4']),
            amount_paisa: n(r['amount_paisa']),
            owed_paisa: n(r['owed_paisa']),
            currency: s(r['currency']),
            direction: 'debit',
            merchant_raw: s(r['merchant_raw']),
            merchant_display: s(r['merchant_display']),
            category_id: categoryIdFor(sOrNull(r['category'])),
            city: sOrNull(r['city']),
            country: sOrNull(r['country']),
            txn_date: s(r['txn_date']),
            received_at: n(r['received_at']),
            remaining_limit_paisa: nOrNull(r['remaining_limit_paisa']),
            dedupe_hash: s(r['dedupe_hash']),
            source: s(r['origin']),
            splitwise_status: s(r['splitwise_status']),
            splitwise_expense_id: sOrNull(r['splitwise_expense_id']),
            note: sOrNull(r['note']),
            created_at: n(r['created_at']),
          },
    fromRemote: async (r, refs) => {
      const card = await refs.cardId(r['card_id']);
      return card === null
        ? null
        : {
            uuid: r.id,
            card_id: card,
            last4: s(r['last4']),
            amount_paisa: n(r['amount_paisa']),
            owed_paisa: n(r['owed_paisa']),
            currency: s(r['currency']),
            merchant_raw: s(r['merchant_raw']),
            merchant_display: s(r['merchant_display']),
            category: localCategoryFor(sOrNull(r['category_id'])) ?? 'other',
            city: sOrNull(r['city']),
            country: sOrNull(r['country']),
            txn_date: s(r['txn_date']),
            received_at: n(r['received_at']),
            remaining_limit_paisa: nOrNull(r['remaining_limit_paisa']),
            dedupe_hash: s(r['dedupe_hash']),
            // Statement lines arrive in phase 4; until then they show as hand-entered.
            origin: r['source'] === 'sms' ? 'sms' : 'manual',
            splitwise_status: s(r['splitwise_status']),
            splitwise_expense_id: sOrNull(r['splitwise_expense_id']),
            note: sOrNull(r['note']),
            created_at: n(r['created_at']),
            updated_at: n(r.updated_at),
          };
    },
    localNaturalKey: (v) => ({ where: 'dedupe_hash = ?', params: [v['dedupe_hash']] }),
    remoteNaturalKey: (r) => ({ dedupe_hash: s(r['dedupe_hash']) }),
  },
  {
    local: 'merchant_aliases',
    remote: 'merchant_rules',
    key: 'merchant_raw',
    select: 'SELECT x.* FROM merchant_aliases x',
    toRemote: (r) => ({
      ...base(r),
      merchant_raw: s(r['merchant_raw']),
      display_name: s(r['display_name']),
      category_id: categoryIdFor(sOrNull(r['category'])),
    }),
    fromRemote: async (r) => ({
      uuid: r.id,
      merchant_raw: s(r['merchant_raw']),
      display_name: s(r['display_name']),
      category: localCategoryFor(sOrNull(r['category_id'])),
      updated_at: n(r.updated_at),
    }),
    localNaturalKey: (v) => ({ where: 'merchant_raw = ?', params: [v['merchant_raw']] }),
    remoteNaturalKey: (r) => ({ merchant_raw: s(r['merchant_raw']) }),
  },
  {
    local: 'settlements',
    remote: 'settlements',
    key: 'id',
    select: 'SELECT x.*, c.uuid AS card_uuid FROM settlements x JOIN cards c ON c.id = x.card_id',
    toRemote: (r) => ({
      ...base(r),
      card_id: s(r['card_uuid']),
      cycle_end: s(r['cycle_end']),
      owed_paisa: n(r['owed_paisa']),
      received_paisa: n(r['received_paisa']),
      received_on: s(r['received_on']),
      created_at: n(r['created_at']),
    }),
    fromRemote: async (r, refs) => {
      const card = await refs.cardId(r['card_id']);
      return card === null
        ? null
        : {
            uuid: r.id,
            card_id: card,
            cycle_end: s(r['cycle_end']),
            owed_paisa: n(r['owed_paisa']),
            received_paisa: n(r['received_paisa']),
            received_on: s(r['received_on']),
            created_at: n(r['created_at']),
            updated_at: n(r.updated_at),
          };
    },
    localNaturalKey: (v) => ({ where: 'card_id = ? AND cycle_end = ?', params: [v['card_id'], v['cycle_end']] }),
    remoteNaturalKey: (r) => ({ card_id: s(r['card_id']), cycle_end: s(r['cycle_end']) }),
  },
  {
    local: 'gaps',
    remote: 'gaps',
    key: 'id',
    select: `SELECT x.*, f.uuid AS from_uuid, t.uuid AS to_uuid, r.uuid AS resolved_uuid, a.uuid AS account_uuid
      FROM gaps x
      JOIN transactions f ON f.id = x.from_txn_id
      JOIN transactions t ON t.id = x.to_txn_id
      LEFT JOIN transactions r ON r.id = x.resolved_txn_id
      JOIN cards fc ON fc.id = f.card_id
      LEFT JOIN card_accounts a ON a.id = fc.card_account_id`,
    toRemote: (r) =>
      r['account_uuid'] === null
        ? null
        : {
            ...base(r),
            card_account_id: s(r['account_uuid']),
            from_txn_id: s(r['from_uuid']),
            to_txn_id: s(r['to_uuid']),
            amount_paisa: n(r['amount_paisa']),
            expected_paisa: n(r['expected_paisa']),
            actual_paisa: n(r['actual_paisa']),
            direction: s(r['direction']),
            resolution: s(r['resolution']),
            resolved_txn_id: sOrNull(r['resolved_uuid']),
            created_at: n(r['created_at']),
          },
    fromRemote: async (r, refs) => {
      const from = await refs.txnId(r['from_txn_id']);
      const to = await refs.txnId(r['to_txn_id']);
      if (from === null || to === null) {
        return null;
      }
      return {
        uuid: r.id,
        from_txn_id: from,
        to_txn_id: to,
        amount_paisa: n(r['amount_paisa']),
        expected_paisa: n(r['expected_paisa']),
        actual_paisa: n(r['actual_paisa']),
        direction: s(r['direction']),
        resolution: s(r['resolution']),
        resolved_txn_id: r['resolved_txn_id'] ? await refs.txnId(r['resolved_txn_id']) : null,
        created_at: n(r['created_at']),
        updated_at: n(r.updated_at),
      };
    },
    localNaturalKey: (v) => ({
      where: 'from_txn_id = ? AND to_txn_id = ?',
      params: [v['from_txn_id'], v['to_txn_id']],
    }),
    remoteNaturalKey: (r) => ({ from_txn_id: s(r['from_txn_id']), to_txn_id: s(r['to_txn_id']) }),
  },
];
