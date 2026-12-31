// What the sync engine needs from the server. The real implementation talks to
// Supabase (supabase-transport.ts); tests use an in-memory server
// (memory-remote.ts) with the same rules as the Postgres triggers.

export type RemoteTable = 'card_accounts' | 'cards' | 'transactions' | 'merchant_rules' | 'settlements' | 'gaps';

/** A server row: snake_case columns, uuids for ids and references. */
export type RemoteRow = Record<string, unknown> & { id: string; updated_at: number; deleted_at?: number | null };

/** Rows are pulled in (synced_at, id) order; the cursor is the last one seen. */
export interface PullCursor {
  syncedAt: string;
  id: string;
}

export interface PulledRow {
  row: RemoteRow;
  cursor: PullCursor;
}

/** A row clashes with another of the user's rows on a unique key (e.g. the same SMS charge). */
export class SyncConflictError extends Error {}

/** The device is offline or the server can't be reached; try again later. */
export class SyncUnavailableError extends Error {}

/** The session is no longer valid; the user has to sign in again. */
export class SyncAuthError extends Error {}

export interface SyncTransport {
  /** Insert or update rows by id. Throws SyncConflictError on a unique-key clash. */
  upsert(table: RemoteTable, rows: RemoteRow[]): Promise<void>;
  /** Soft-delete rows, each at the time it was deleted on the device. */
  softDelete(table: RemoteTable, deletions: { id: string; deletedAt: number }[]): Promise<void>;
  /**
   * The user's rows changed after `after` (all rows when null), oldest first.
   * `overlap` (first page of a pull) also re-reads the last few seconds before
   * the cursor, in case a slow transaction committed rows stamped earlier;
   * applying a row twice is harmless.
   */
  pull(table: RemoteTable, after: PullCursor | null, limit: number, overlap?: boolean): Promise<PulledRow[]>;
  /** The user's live row matching every column in `match`, if any. */
  findOne(table: RemoteTable, match: Record<string, string | number>): Promise<RemoteRow | null>;
}
