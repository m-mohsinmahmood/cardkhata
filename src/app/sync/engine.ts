import { queryOne } from '../data/db';
import type { SqlDb, SqlValue } from '../data/db';
import type { Refs, Row, TableSpec } from './tables';
import { TABLE_SPECS } from './tables';
import type { PullCursor, RemoteRow, SyncTransport } from './transport';
import { SyncConflictError } from './transport';

// Offline-first sync (PLAN-v2.md "Sync rules"). The phone works fully offline;
// triggers keep a queue of changed rows (sync_outbox). A sync pushes that queue,
// then pulls every row changed on the server since the last pull. The server
// decides conflicts (last write wins; a paid bill stays paid), so after a pull
// the device holds the winning version of every row.

const PAGE = 500;
const PUSH_BATCH = 200;
const OWNER = 'owner_user_id';
const PULLED_ONCE = 'pulled_once';
const cursorKey = (table: string): string => `cursor:${table}`;

export interface SyncReport {
  pushed: number;
  /** Rows changed on this device by the pull. */
  pulled: number;
  /** Pulled rows whose referenced card or charge isn't on this device. */
  skipped: number;
  /** Pushed rows that turned out to exist on the server already (e.g. the same SMS charge). */
  merged: number;
}

/** This device's data belongs to a different account than the one signed in. */
export class SyncAccountMismatchError extends Error {
  constructor() {
    super('This phone already syncs with another account. Sign in with that account.');
  }
}

interface OutboxEntry {
  table_name: string;
  row_uuid: string;
  op: 'upsert' | 'delete';
  queued_at: number;
}

/** The cloud account this device's data belongs to (set by its first sync), if any. */
export async function syncOwner(db: SqlDb): Promise<string | null> {
  const r = await queryOne<Row>(db, 'SELECT value FROM sync_state WHERE key = ?', [OWNER]);
  return r ? String(r['value']) : null;
}

export class SyncEngine {
  constructor(
    private readonly db: SqlDb,
    private readonly remote: SyncTransport,
  ) {}

  /** Changes made on this device that haven't reached the server yet. */
  async pendingCount(): Promise<number> {
    const r = await queryOne<Row>(this.db, 'SELECT COUNT(*) AS n FROM sync_outbox');
    return Number(r?.['n'] ?? 0);
  }

  async sync(userId: string): Promise<SyncReport> {
    const owner = await this.state(OWNER);
    if (owner !== null && owner !== userId) {
      throw new SyncAccountMismatchError();
    }
    await this.setState(OWNER, userId);
    const report: SyncReport = { pushed: 0, pulled: 0, skipped: 0, merged: 0 };
    // First sync on this device: take the server's copy of rows we both have
    // (same charge, same card) before pushing, so nothing is stored twice.
    if ((await this.state(PULLED_ONCE)) === null) {
      await this.pull(report);
    }
    await this.push(report);
    await this.pull(report);
    await this.setState(PULLED_ONCE, '1');
    return report;
  }

  // ---------- push ----------

  private async push(report: SyncReport): Promise<void> {
    const entries = await this.db.query<OutboxEntry>(
      'SELECT table_name, row_uuid, op, queued_at FROM sync_outbox ORDER BY queued_at',
    );
    for (const spec of TABLE_SPECS) {
      const upserts = entries.filter((e) => e.table_name === spec.local && e.op === 'upsert');
      for (let i = 0; i < upserts.length; i += PUSH_BATCH) {
        report.pushed += await this.pushUpserts(spec, upserts.slice(i, i + PUSH_BATCH), report);
      }
    }
    for (const spec of [...TABLE_SPECS].reverse()) {
      const deletes = entries.filter((e) => e.table_name === spec.local && e.op === 'delete');
      if (deletes.length > 0) {
        await this.remote.softDelete(
          spec.remote,
          deletes.map((e) => ({ id: e.row_uuid, deletedAt: Number(e.queued_at) })),
        );
        await this.clearEntries(deletes);
        report.pushed += deletes.length;
      }
    }
  }

  private async pushUpserts(spec: TableSpec, entries: OutboxEntry[], report: SyncReport): Promise<number> {
    const rows = await this.localRows(
      spec,
      entries.map((e) => e.row_uuid),
    );
    const byUuid = new Map(rows.map((r) => [String(r['uuid']), r]));
    const remoteRows: RemoteRow[] = [];
    const sendable: OutboxEntry[] = [];
    const unsendable: OutboxEntry[] = [];
    for (const e of entries) {
      const r = byUuid.get(e.row_uuid);
      const remote = r ? spec.toRemote(r) : null;
      if (remote) {
        remoteRows.push(remote);
        sendable.push(e);
      } else {
        // Deleted locally since it was queued, or what it hangs off is gone.
        unsendable.push(e);
      }
    }
    await this.clearEntries(unsendable);
    if (remoteRows.length === 0) {
      return 0;
    }
    try {
      await this.remote.upsert(spec.remote, remoteRows);
      await this.clearEntries(sendable);
      return remoteRows.length;
    } catch (e) {
      if (!(e instanceof SyncConflictError)) {
        throw e;
      }
    }
    // Some row clashes on a unique key: send them one by one and merge the clashing ones.
    let sent = 0;
    for (let i = 0; i < remoteRows.length; i++) {
      try {
        await this.remote.upsert(spec.remote, [remoteRows[i]]);
        await this.clearEntries([sendable[i]]);
        sent++;
      } catch (e) {
        if (!(e instanceof SyncConflictError) || !(await this.mergeWithServerCopy(spec, remoteRows[i]))) {
          throw e;
        }
        report.merged++;
        sent++;
      }
    }
    return sent;
  }

  /**
   * The server already has this row under another id (e.g. both phones imported
   * the same SMS before they synced). Adopt the server's id, then send our
   * version under it; last write wins decides which values stay.
   */
  private async mergeWithServerCopy(spec: TableSpec, row: RemoteRow): Promise<boolean> {
    const match = spec.remoteNaturalKey(row);
    const server = match ? await this.remote.findOne(spec.remote, match) : null;
    if (!server || server.id === row.id) {
      return false;
    }
    await this.applying(async () => {
      await this.db.run(`UPDATE ${spec.local} SET uuid = ? WHERE uuid = ?`, [server.id, row.id]);
      await this.db.run('DELETE FROM sync_outbox WHERE table_name = ? AND row_uuid = ?', [spec.local, row.id]);
    });
    await this.remote.upsert(spec.remote, [{ ...row, id: server.id }]);
    return true;
  }

  private async localRows(spec: TableSpec, uuids: string[]): Promise<Row[]> {
    const marks = uuids.map(() => '?').join(', ');
    return this.db.query<Row>(`${spec.select} WHERE x.uuid IN (${marks})`, uuids);
  }

  /** Remove sent entries, unless the row changed again meanwhile (newer queued_at). */
  private async clearEntries(entries: OutboxEntry[]): Promise<void> {
    for (const e of entries) {
      await this.db.run('DELETE FROM sync_outbox WHERE table_name = ? AND row_uuid = ? AND queued_at = ?', [
        e.table_name,
        e.row_uuid,
        e.queued_at,
      ]);
    }
  }

  // ---------- pull ----------

  private async pull(report: SyncReport): Promise<void> {
    // Fetch everything first, then apply in one transaction: parents before
    // children for new and changed rows, children before parents for deletes.
    const fetched = new Map<TableSpec, RemoteRow[]>();
    const cursors = new Map<TableSpec, PullCursor>();
    for (const spec of TABLE_SPECS) {
      const raw = await this.state(cursorKey(spec.local));
      let cursor: PullCursor | null = raw ? (JSON.parse(raw) as PullCursor) : null;
      const rows: RemoteRow[] = [];
      for (let first = true; ; first = false) {
        const page = await this.remote.pull(spec.remote, cursor, PAGE, first);
        rows.push(...page.map((p) => p.row));
        if (page.length > 0) {
          cursor = page[page.length - 1].cursor;
        }
        if (page.length < PAGE) {
          break;
        }
      }
      fetched.set(spec, rows);
      if (cursor) {
        cursors.set(spec, cursor);
      }
    }

    await this.applying(async () => {
      const refs = this.refs();
      for (const spec of TABLE_SPECS) {
        for (const row of fetched.get(spec) ?? []) {
          if (!row.deleted_at) {
            await this.applyRow(spec, row, refs, report);
          }
        }
      }
      for (const spec of [...TABLE_SPECS].reverse()) {
        for (const row of fetched.get(spec) ?? []) {
          if (row.deleted_at) {
            await this.applyDelete(spec, row, report);
          }
        }
      }
      await this.dropOrphanAccounts();
      for (const [spec, cursor] of cursors) {
        await this.setState(cursorKey(spec.local), JSON.stringify(cursor));
      }
    });
  }

  /**
   * A card account that holds no card any more — typically this phone's own
   * BOP account after its cards turned out to be on the server already, under
   * the account from the other phone. Card accounts only exist with a card in
   * phase 1, so it is deleted (and the delete synced; for an account the server
   * never saw, that is a no-op) instead of lingering as an empty duplicate.
   */
  private async dropOrphanAccounts(): Promise<void> {
    const orphans = await this.db.query<Row>(
      'SELECT id, uuid FROM card_accounts a WHERE NOT EXISTS (SELECT 1 FROM cards c WHERE c.card_account_id = a.id)',
    );
    for (const o of orphans) {
      await this.db.run('DELETE FROM card_accounts WHERE id = ?', [o['id']]);
      await this.db.run("DELETE FROM sync_outbox WHERE table_name = 'card_accounts' AND row_uuid = ?", [o['uuid']]);
      await this.db.run(
        "INSERT INTO sync_outbox (table_name, row_uuid, op, queued_at) VALUES ('card_accounts', ?, 'delete', ?)",
        [o['uuid'], Date.now()],
      );
    }
  }

  private async applyRow(spec: TableSpec, remote: RemoteRow, refs: Refs, report: SyncReport): Promise<void> {
    const values = await spec.fromRemote(remote, refs);
    if (values === null) {
      report.skipped++;
      return;
    }
    let local = await this.byUuid(spec, remote.id);
    if (!local) {
      const nk = spec.localNaturalKey(values);
      local = nk ? await queryOne<Row>(this.db, `SELECT * FROM ${spec.local} WHERE ${nk.where}`, nk.params) : null;
    }
    if (!local) {
      const cols = Object.keys(values);
      await this.db.run(
        `INSERT INTO ${spec.local} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
        cols.map((c) => values[c]),
      );
      report.pulled++;
      return;
    }

    const localUuid = String(local['uuid']);
    const localUpdated = Number(local['updated_at']);
    const pending = await this.isPending(spec, localUuid);
    const localNewer = pending && localUpdated > remote.updated_at;
    if (localUuid !== remote.id) {
      // The same row under two ids (e.g. the same SMS on two phones): keep the server's id.
      await this.db.run('DELETE FROM sync_outbox WHERE table_name = ? AND row_uuid = ?', [spec.local, localUuid]);
      if (localNewer) {
        await this.db.run(`UPDATE ${spec.local} SET uuid = ? WHERE ${spec.key} = ?`, [remote.id, local[spec.key]]);
        await this.enqueue(spec, remote.id);
        report.pulled++;
        return;
      }
    } else if (localNewer || (!pending && localUpdated === remote.updated_at)) {
      return; // Ours is newer and still to be pushed, or we already have this version.
    }
    const cols = Object.keys(values);
    await this.db.run(`UPDATE ${spec.local} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE ${spec.key} = ?`, [
      ...cols.map((c) => values[c]),
      local[spec.key],
    ]);
    await this.db.run('DELETE FROM sync_outbox WHERE table_name = ? AND row_uuid = ?', [spec.local, remote.id]);
    report.pulled++;
  }

  private async applyDelete(spec: TableSpec, remote: RemoteRow, report: SyncReport): Promise<void> {
    const local = await this.byUuid(spec, remote.id);
    if (!local) {
      return;
    }
    if ((await this.isPending(spec, remote.id)) && Number(local['updated_at']) > remote.updated_at) {
      return; // Edited here after it was deleted there: our edit is pushed next.
    }
    try {
      await this.db.run(`DELETE FROM ${spec.local} WHERE ${spec.key} = ?`, [local[spec.key]]);
      await this.db.run('DELETE FROM sync_outbox WHERE table_name = ? AND row_uuid = ?', [spec.local, remote.id]);
      report.pulled++;
    } catch {
      // Still referenced here (e.g. a card with charges this device kept): keep it.
      report.skipped++;
    }
  }

  // ---------- helpers ----------

  private refs(): Refs {
    const lookup =
      (table: string) =>
      async (uuid: unknown): Promise<number | null> => {
        if (typeof uuid !== 'string') {
          return null;
        }
        const r = await queryOne<Row>(this.db, `SELECT id FROM ${table} WHERE uuid = ?`, [uuid]);
        return r ? Number(r['id']) : null;
      };
    return { accountId: lookup('card_accounts'), cardId: lookup('cards'), txnId: lookup('transactions') };
  }

  private byUuid(spec: TableSpec, uuid: string): Promise<Row | null> {
    return queryOne<Row>(this.db, `SELECT * FROM ${spec.local} WHERE uuid = ?`, [uuid]);
  }

  private async isPending(spec: TableSpec, uuid: string): Promise<boolean> {
    return (
      (await queryOne<Row>(this.db, 'SELECT 1 AS x FROM sync_outbox WHERE table_name = ? AND row_uuid = ?', [
        spec.local,
        uuid,
      ])) !== null
    );
  }

  private async enqueue(spec: TableSpec, uuid: string): Promise<void> {
    await this.db.run('DELETE FROM sync_outbox WHERE table_name = ? AND row_uuid = ?', [spec.local, uuid]);
    await this.db.run("INSERT INTO sync_outbox (table_name, row_uuid, op, queued_at) VALUES (?, ?, 'upsert', ?)", [
      spec.local,
      uuid,
      Date.now(),
    ]);
  }

  /** Run `fn` in one transaction with the outbox triggers switched off. */
  private async applying(fn: () => Promise<void>): Promise<void> {
    await this.db.transaction(async () => {
      await this.db.run('UPDATE sync_meta SET applying = 1 WHERE id = 1');
      try {
        await fn();
      } finally {
        await this.db.run('UPDATE sync_meta SET applying = 0 WHERE id = 1');
      }
    });
  }

  private async state(key: string): Promise<string | null> {
    const r = await queryOne<Row>(this.db, 'SELECT value FROM sync_state WHERE key = ?', [key]);
    return r ? String(r['value']) : null;
  }

  private async setState(key: string, value: SqlValue): Promise<void> {
    await this.db.run(
      'INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      [key, value],
    );
  }

  /** Forget the account link and cursors (after the local data was cleared on sign-out). */
  async resetState(): Promise<void> {
    await this.db.run('DELETE FROM sync_state');
  }
}
