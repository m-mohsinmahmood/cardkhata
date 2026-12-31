import type { PullCursor, PulledRow, RemoteRow, RemoteTable, SyncTransport } from './transport';
import { SyncConflictError, SyncUnavailableError } from './transport';

// An in-memory stand-in for the Supabase server, for tests. It applies the same
// rules as supabase/migrations (which are tested against real Postgres in
// supabase/tests): rows are private to their user, an older write never
// replaces a newer one, every write moves synced_at, and the unique keys
// (one live row per SMS charge, merchant, settlement, gap) hold.

type Stored = RemoteRow & { user_id: string; synced_at: string };

const UNIQUE: Partial<Record<RemoteTable, string[]>> = {
  transactions: ['dedupe_hash'],
  merchant_rules: ['merchant_raw'],
  settlements: ['card_id', 'cycle_end'],
  gaps: ['from_txn_id', 'to_txn_id'],
};

export class MemoryServer {
  private readonly tables = new Map<RemoteTable, Map<string, Stored>>();
  private clock = 0;

  table(name: RemoteTable): Map<string, Stored> {
    let t = this.tables.get(name);
    if (!t) {
      t = new Map();
      this.tables.set(name, t);
    }
    return t;
  }

  /** Live (not deleted) rows of a user. */
  rows(name: RemoteTable, userId: string): Stored[] {
    return [...this.table(name).values()].filter((r) => r.user_id === userId && !r.deleted_at);
  }

  tick(): string {
    this.clock++;
    return String(this.clock).padStart(10, '0');
  }
}

export class MemoryRemote implements SyncTransport {
  online = true;

  constructor(
    private readonly server: MemoryServer,
    private readonly userId: string,
  ) {}

  private check(): void {
    if (!this.online) {
      throw new SyncUnavailableError('offline');
    }
  }

  private own(table: RemoteTable, id: string): Stored | undefined {
    const row = this.server.table(table).get(id);
    if (row && row.user_id !== this.userId) {
      throw new Error('new row violates row-level security policy');
    }
    return row;
  }

  async upsert(table: RemoteTable, rows: RemoteRow[]): Promise<void> {
    this.check();
    const keys = UNIQUE[table];
    // All or nothing, like one INSERT … ON CONFLICT statement.
    for (const row of rows) {
      this.own(table, row.id);
      if (keys && !row.deleted_at) {
        const clash = this.server
          .rows(table, this.userId)
          .find((r) => r.id !== row.id && keys.every((k) => String(r[k]) === String(row[k])));
        if (clash) {
          throw new SyncConflictError(`duplicate key value violates unique constraint on ${table}`);
        }
      }
    }
    for (const row of rows) {
      const existing = this.own(table, row.id);
      const syncedAt = this.server.tick();
      const next: Stored =
        existing && row.updated_at < existing.updated_at
          ? { ...existing, synced_at: syncedAt }
          : { ...existing, ...row, user_id: this.userId, synced_at: syncedAt };
      this.server.table(table).set(row.id, next);
    }
  }

  async softDelete(table: RemoteTable, deletions: { id: string; deletedAt: number }[]): Promise<void> {
    this.check();
    for (const d of deletions) {
      const existing = this.own(table, d.id);
      if (!existing) {
        continue;
      }
      const syncedAt = this.server.tick();
      this.server
        .table(table)
        .set(
          d.id,
          d.deletedAt < existing.updated_at
            ? { ...existing, synced_at: syncedAt }
            : { ...existing, deleted_at: d.deletedAt, updated_at: d.deletedAt, synced_at: syncedAt },
        );
    }
  }

  async pull(table: RemoteTable, after: PullCursor | null, limit: number): Promise<PulledRow[]> {
    this.check();
    return [...this.server.table(table).values()]
      .filter((r) => r.user_id === this.userId)
      .filter((r) => !after || r.synced_at > after.syncedAt || (r.synced_at === after.syncedAt && r.id > after.id))
      .sort((a, b) => a.synced_at.localeCompare(b.synced_at) || a.id.localeCompare(b.id))
      .slice(0, limit)
      .map((r) => ({ row: { ...r }, cursor: { syncedAt: r.synced_at, id: r.id } }));
  }

  async findOne(table: RemoteTable, match: Record<string, string | number>): Promise<RemoteRow | null> {
    this.check();
    const hit = this.server
      .rows(table, this.userId)
      .find((r) => Object.entries(match).every(([k, v]) => String(r[k]) === String(v)));
    return hit ? { ...hit } : null;
  }
}
