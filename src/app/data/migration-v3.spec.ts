import { findChainGaps } from '../core/gap-check';
import { ingestMessages } from '../core/ingest';
import { halfOf } from '../core/money';
import { exportBackup, restoreBackup } from '../core/backup';
import type { SqlDb, SqlValue } from './db';
import { MIGRATIONS, migrate } from './migrations';
import { Repo } from './repo';
import { SqlJsDb } from './sqljs-db';
import { addFixtureCards, fixtureMessages } from './testing';

// v2 phase 1 gate (PLAN-v2.md): "v1 data migrates intact".

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type Row = Record<string, SqlValue>;

/** A database at schema v2 (the shipped v1.1 app) holding a realistic v1 history. */
async function v1Database(): Promise<{ db: SqlDb; repo: Repo }> {
  const db = await SqlJsDb.open();
  await migrate(
    db,
    MIGRATIONS.filter((m) => m.version <= 2),
  );
  const repo = new Repo(db, () => Date.UTC(2026, 10, 1));
  await repo.setSetting('statement_day', '22');
  await addFixtureCards(repo);
  await ingestMessages(repo, fixtureMessages());
  await repo.syncGaps(findChainGaps(await repo.listChain()));
  const [gap] = await repo.listGaps();
  await repo.resolveGap(gap.id, 'dismissed');
  const txns = await repo.listTxns();
  const harry = txns.find((t) => t.merchantRaw === "HARRY'S OVEN")!;
  await repo.updateTxn(harry.id, { owedPaisa: halfOf(harry.amountPaisa), note: 'dinner' });
  await repo.setStatus([txns[0].id, txns[1].id], 'added');
  await repo.setStatus([txns[2].id], 'personal');
  await repo.setAlias('HEALTH ZONE PLUS PHA', 'Health Zone Pharmacy', 'pharmacy');
  const card = (await repo.getCardByLast4('9577'))!;
  await repo.settle(card.id, '2026-11-22', 1807442, 1800000, '2026-11-25');
  return { db, repo };
}

/** The v1 columns of a table, in a stable order, for before/after comparison. */
async function snapshot(db: SqlDb, table: string, columns: string): Promise<Row[]> {
  return db.query<Row>(`SELECT ${columns} FROM ${table} ORDER BY rowid`);
}

const V1_COLUMNS: Record<string, string> = {
  cards: 'id, holder_name, last4, colour, track_splitwise, created_at',
  transactions: `id, card_id, last4, amount_paisa, owed_paisa, currency, merchant_raw, merchant_display, category, city,
    country, txn_date, received_at, remaining_limit_paisa, raw_sms_id, dedupe_hash, origin, splitwise_status,
    splitwise_expense_id, note, created_at, updated_at`,
  raw_sms: '*',
  merchant_aliases: 'merchant_raw, display_name, category',
  gaps: '*',
  settlements: 'id, card_id, cycle_end, owed_paisa, received_paisa, received_on, created_at',
  settings: '*',
};

describe('schema v3 (v2 phase 1)', () => {
  let db: SqlDb;
  let repo: Repo;

  beforeEach(async () => {
    ({ db, repo } = await v1Database());
  });

  afterEach(async () => {
    await db.close();
  });

  it('GATE: migrates v1 data intact', async () => {
    const before: Record<string, Row[]> = {};
    for (const [t, cols] of Object.entries(V1_COLUMNS)) {
      before[t] = await snapshot(db, t, cols);
    }
    expect(before['transactions'].length).toBe(6);

    expect(await migrate(db)).toBe(3);

    for (const [t, cols] of Object.entries(V1_COLUMNS)) {
      const after = await snapshot(db, t, cols);
      if (t === 'gaps') {
        // gaps gains a uuid column; every v1 column is unchanged.
        expect(after.map(({ uuid: _u, ...rest }) => rest))
          .withContext(t)
          .toEqual(before[t]);
      } else {
        expect(after).withContext(t).toEqual(before[t]);
      }
    }
  });

  it('puts the v1 cards under one BOP credit card account with the v1 statement day', async () => {
    await migrate(db);
    const accounts = await repo.listCardAccounts();
    expect(accounts.length).toBe(1);
    expect(accounts[0]).toEqual(jasmine.objectContaining({ bankId: 'bop', type: 'credit', statementDay: 22 }));
    const cards = await repo.listCards();
    expect(cards.length).toBe(3);
    expect(cards.every((c) => c.cardAccountId === accounts[0].id)).toBeTrue();
  });

  it('gives every synced row a unique v4 uuid and queues it for the first sync', async () => {
    await migrate(db);
    const all: string[] = [];
    for (const t of ['card_accounts', 'cards', 'transactions', 'merchant_aliases', 'settlements', 'gaps']) {
      const rows = await db.query<Row>(`SELECT uuid, updated_at FROM ${t}`);
      expect(rows.length).withContext(t).toBeGreaterThan(0);
      for (const r of rows) {
        expect(String(r['uuid'])).withContext(t).toMatch(UUID_RE);
        expect(Number(r['updated_at'])).withContext(t).toBeGreaterThan(0);
        all.push(String(r['uuid']));
      }
      const queued = await db.query<Row>(`SELECT op FROM sync_outbox WHERE table_name = ?`, [t]);
      expect(queued.length).withContext(t).toBe(rows.length);
      expect(queued.every((q) => q['op'] === 'upsert')).toBeTrue();
    }
    expect(new Set(all).size).toBe(all.length);
  });

  it('never syncs raw SMS', async () => {
    await migrate(db);
    const cols = (await db.query<Row>('PRAGMA table_info(raw_sms)')).map((c) => c['name']);
    expect(cols).not.toContain('uuid');
    expect((await db.query<Row>(`SELECT * FROM sync_outbox WHERE table_name = 'raw_sms'`)).length).toBe(0);
  });

  describe('outbox triggers', () => {
    beforeEach(async () => {
      await migrate(db);
      await db.run('DELETE FROM sync_outbox');
    });

    const outbox = (): Promise<Row[]> =>
      db.query<Row>('SELECT table_name, row_uuid, op FROM sync_outbox ORDER BY table_name');

    it('queues inserts, updates and deletes from ordinary v1 code', async () => {
      const id = await repo.insertCard({ holderName: 'New', last4: '1111', colour: 'ocean', trackSplitwise: false });
      const card = await db.query<Row>('SELECT uuid, updated_at, card_account_id FROM cards WHERE id = ?', [id]);
      expect(String(card[0]['uuid'])).toMatch(UUID_RE);
      expect(card[0]['card_account_id']).not.toBeNull();
      expect(await outbox()).toEqual([{ table_name: 'cards', row_uuid: card[0]['uuid'], op: 'upsert' }]);

      await db.run('DELETE FROM sync_outbox');
      await repo.updateCard(id, { holderName: 'Renamed', last4: '1111', colour: 'ocean', trackSplitwise: false });
      expect((await outbox()).map((r) => r['op'])).toEqual(['upsert']);

      await db.run('DELETE FROM sync_outbox');
      await repo.deleteCard(id);
      expect(await outbox()).toEqual([{ table_name: 'cards', row_uuid: card[0]['uuid'], op: 'delete' }]);
    });

    it('stamps updated_at when a v1 update does not', async () => {
      const [t] = await repo.listTxns();
      await db.run('UPDATE transactions SET updated_at = 1 WHERE id = ?', [t.id]);
      await repo.linkRawToTxn(t.id, t.rawSmsId!); // a v1 update that leaves updated_at alone
      const [r] = await db.query<Row>('SELECT updated_at FROM transactions WHERE id = ?', [t.id]);
      expect(Number(r['updated_at'])).toBeGreaterThan(1_700_000_000_000);
    });

    it('"Clear all" queues a delete for every transaction, gap and settlement', async () => {
      await repo.clearActivity();
      const ops = await outbox();
      expect(ops.filter((o) => o['table_name'] === 'transactions' && o['op'] === 'delete').length).toBe(6);
      expect(ops.filter((o) => o['table_name'] === 'gaps').length).toBe(1);
      expect(ops.filter((o) => o['table_name'] === 'settlements').length).toBe(1);
      expect(ops.some((o) => o['table_name'] === 'cards')).toBeFalse();
    });

    it('stays quiet while a pull is being applied', async () => {
      await db.run('UPDATE sync_meta SET applying = 1');
      await repo.setAlias('ARAMCO', 'Aramco Fuel', 'fuel');
      await db.run('UPDATE sync_meta SET applying = 0');
      expect(await outbox()).toEqual([]);
    });
  });

  it('restores a v1 backup: its cards get a card account', async () => {
    // What the v1.1 app wrote: schema 2, v1 tables only.
    const tables: Record<string, Row[]> = {};
    for (const t of ['cards', 'raw_sms', 'merchant_aliases', 'settings', 'transactions', 'gaps', 'settlements']) {
      tables[t] = await db.query<Row>(`SELECT * FROM ${t} ORDER BY rowid`);
    }
    const legacy = { format: 'cardkhata-backup', schemaVersion: 2, exportedAt: '2026-11-08T00:00:00Z', tables };

    await migrate(db);
    await restoreBackup(db, legacy);
    const accounts = await repo.listCardAccounts();
    expect(accounts.length).toBe(1);
    expect((await repo.listCards()).every((c) => c.cardAccountId === accounts[0].id)).toBeTrue();
    expect((await repo.listTxns()).length).toBe(6);
  });

  it('a v3 backup round-trips card accounts and uuids', async () => {
    await migrate(db);
    const hbl = await repo.createCardAccount('hbl', 'debit');
    await repo.insertCard({
      holderName: 'Me',
      last4: '2222',
      colour: 'indigo',
      trackSplitwise: false,
      cardAccountId: hbl,
    });
    const uuids = await db.query<Row>('SELECT uuid FROM cards ORDER BY id');
    const backup = await exportBackup(db);
    await restoreBackup(db, backup);
    expect((await repo.listCardAccounts()).map((a) => `${a.bankId}/${a.type}`)).toEqual(['bop/credit', 'hbl/debit']);
    expect(await db.query<Row>('SELECT uuid FROM cards ORDER BY id')).toEqual(uuids);
  });
});
