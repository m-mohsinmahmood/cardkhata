import { findChainGaps } from '../core/gap-check';
import { ingestMessages } from '../core/ingest';
import { newManualTxn } from '../core/manual';
import { halfOf } from '../core/money';
import type { Repo } from '../data/repo';
import { addFixtureCards, fixtureMessages, openTestRepo } from '../data/testing';
import { SyncAccountMismatchError, SyncEngine } from './engine';
import { MemoryRemote, MemoryServer } from './memory-remote';
import { SyncUnavailableError } from './transport';

// v2 phase 1 gates (PLAN-v2.md): "v1 data migrates intact" (through the cloud,
// onto a second device) and "offline edits sync after reconnect".

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

interface Device {
  repo: Repo;
  remote: MemoryRemote;
  engine: SyncEngine;
  clock: { now: number };
}

async function device(server: MemoryServer, userId = USER): Promise<Device> {
  const clock = { now: Date.now() };
  const repo = await openTestRepo(() => clock.now);
  const remote = new MemoryRemote(server, userId);
  return { repo, remote, engine: new SyncEngine(repo.db, remote), clock };
}

/** A phone with a v1-style history: six charges, statuses, a shared charge, an alias, a settlement, a dismissed gap. */
async function withHistory(d: Device): Promise<void> {
  await addFixtureCards(d.repo);
  await ingestMessages(d.repo, fixtureMessages());
  await d.repo.syncGaps(findChainGaps(await d.repo.listChain()));
  const [gap] = await d.repo.listGaps();
  await d.repo.resolveGap(gap.id, 'dismissed');
  const txns = await d.repo.listTxns();
  const harry = txns.find((t) => t.merchantRaw === "HARRY'S OVEN")!;
  await d.repo.updateTxn(harry.id, { owedPaisa: halfOf(harry.amountPaisa), note: 'dinner' });
  await d.repo.setStatus([txns[0].id, txns[1].id], 'added');
  await d.repo.setStatus([txns[2].id], 'personal');
  await d.repo.setAlias('HEALTH ZONE PLUS PHA', 'Health Zone Pharmacy', 'pharmacy');
  const card = (await d.repo.getCardByLast4('9577'))!;
  await d.repo.settle(card.id, '2026-11-22', 1807442, 1800000, '2026-11-25');
}

/** Everything the user sees, keyed by meaning (not local ids). */
async function view(repo: Repo): Promise<unknown> {
  const cards = await repo.listCards();
  const last4 = new Map(cards.map((c) => [c.id, c.last4]));
  const txns = await repo.listTxns();
  const merchantOf = new Map(txns.map((t) => [t.id, t.merchantRaw]));
  const settlements = [];
  for (const c of cards) {
    const s = await repo.getSettlement(c.id, '2026-11-22');
    if (s) {
      settlements.push({ card: c.last4, owed: s.owedPaisa, received: s.receivedPaisa, on: s.receivedOn });
    }
  }
  return {
    accounts: (await repo.listCardAccounts()).map((a) => ({ bank: a.bankId, type: a.type, day: a.statementDay })),
    cards: cards.map((c) => ({ last4: c.last4, holder: c.holderName, colour: c.colour, track: c.trackSplitwise })),
    txns: txns
      .map((t) => ({
        card: last4.get(t.cardId),
        merchant: t.merchantDisplay,
        amount: t.amountPaisa,
        owed: t.owedPaisa,
        status: t.splitwiseStatus,
        note: t.note,
        category: t.category,
        date: t.txnDate,
        limit: t.remainingLimitPaisa,
        hash: t.dedupeHash,
        origin: t.origin,
      }))
      .sort((a, b) => a.hash.localeCompare(b.hash)),
    aliases: await repo.listAliases(),
    gaps: (await repo.listGaps()).map((g) => ({
      from: merchantOf.get(g.fromTxnId),
      to: merchantOf.get(g.toTxnId),
      amount: g.amountPaisa,
      resolution: g.resolution,
    })),
    settlements,
  };
}

describe('cloud sync (v2 phase 1)', () => {
  let server: MemoryServer;
  let a: Device;
  let b: Device;

  beforeEach(async () => {
    server = new MemoryServer();
    a = await device(server);
    b = await device(server);
    await withHistory(a);
  });

  afterEach(async () => {
    await a.repo.db.close();
    await b.repo.db.close();
  });

  it('GATE: first sign-in uploads the v1 history and a new phone gets all of it', async () => {
    const report = await a.engine.sync(USER);
    expect(report.pushed).toBeGreaterThan(0);
    expect(await a.engine.pendingCount()).toBe(0);
    expect(server.rows('transactions', USER).length).toBe(6);
    expect(server.rows('card_accounts', USER).length).toBe(1);

    await b.engine.sync(USER);
    expect(await view(b.repo)).toEqual(await view(a.repo));
    expect(await b.engine.pendingCount())
      .withContext('pulled rows are not queued again')
      .toBe(0);
  });

  it('GATE: offline edits are kept and sync after reconnect', async () => {
    await a.engine.sync(USER);
    await b.engine.sync(USER);

    a.remote.online = false;
    a.clock.now += 60_000;
    const [first, second] = await a.repo.listTxns();
    await a.repo.setStatus([second.id], 'added');
    await a.repo.updateTxn(first.id, { note: 'checked offline' });
    const card = (await a.repo.getCardByLast4('7855'))!;
    await a.repo.insertTxn(
      newManualTxn(card, { amountPaisa: 45000, merchant: 'Chaye Khana', txnDate: '2026-11-02' }, a.clock.now),
    );
    await a.repo.setAlias('ARAMCO', 'Aramco Fuel', 'fuel');
    await expectAsync(a.engine.sync(USER)).toBeRejectedWithError(SyncUnavailableError);
    expect(await a.engine.pendingCount()).toBeGreaterThan(0);

    a.remote.online = true;
    await a.engine.sync(USER);
    expect(await a.engine.pendingCount()).toBe(0);
    await b.engine.sync(USER);
    expect(await view(b.repo)).toEqual(await view(a.repo));
    expect((await b.repo.listTxns()).some((t) => t.merchantDisplay === 'Chaye Khana')).toBeTrue();
  });

  it('a delete on one phone removes the row on the other', async () => {
    const card = (await a.repo.getCardByLast4('4894'))!;
    const id = (await a.repo.insertTxn(
      newManualTxn(card, { amountPaisa: 120000, merchant: 'Typo', txnDate: '2026-11-03' }, a.clock.now),
    ))!;
    await a.engine.sync(USER);
    await b.engine.sync(USER);
    expect((await b.repo.listTxns()).length).toBe(7);

    await a.repo.deleteTxn(id);
    await a.engine.sync(USER);
    await b.engine.sync(USER);
    expect((await b.repo.listTxns()).length).toBe(6);
    expect(await view(b.repo)).toEqual(await view(a.repo));
  });

  it('last write wins, whichever phone syncs first', async () => {
    await a.engine.sync(USER);
    await b.engine.sync(USER);
    const hash = (await a.repo.listTxns())[0].dedupeHash;
    const on = async (d: Device) => (await d.repo.findTxnByDedupeHash(hash))!;

    a.clock.now += 10_000;
    await a.repo.updateTxn((await on(a)).id, { note: 'older edit' });
    b.clock.now += 20_000;
    await b.repo.updateTxn((await on(b)).id, { note: 'newer edit' });

    await b.engine.sync(USER); // newer edit reaches the server first
    await a.engine.sync(USER); // the older one is pushed after it, and loses
    await b.engine.sync(USER);
    expect((await on(a)).note).toBe('newer edit');
    expect((await on(b)).note).toBe('newer edit');
  });

  it('the same SMS imported on two phones before syncing is stored once', async () => {
    await addFixtureCards(b.repo);
    await ingestMessages(b.repo, fixtureMessages('live'));
    await a.engine.sync(USER);
    const report = await b.engine.sync(USER);

    expect(server.rows('transactions', USER).length).toBe(6);
    expect(server.rows('cards', USER).length).toBe(3);
    expect((await b.repo.listTxns()).length).toBe(6);
    expect(report.merged + report.pulled).toBeGreaterThan(0);
    // Both phones now know each charge by the same id.
    const ids = async (d: Device) =>
      (await d.repo.db.query<{ uuid: string }>('SELECT uuid FROM transactions ORDER BY dedupe_hash')).map(
        (r) => r.uuid,
      );
    expect(await ids(b)).toEqual(await ids(a));
    // A's statuses and notes (made earlier, then synced) win over B's untouched copies.
    expect(await view(b.repo)).toEqual(await view(a.repo));
  });

  it('a re-checked gap keeps the resolution made on the other phone', async () => {
    await a.engine.sync(USER);
    await b.engine.sync(USER);
    await b.repo.syncGaps(findChainGaps(await b.repo.listChain()));
    const gaps = await b.repo.listGaps();
    expect(gaps.length).toBe(1);
    expect(gaps[0].resolution).toBe('dismissed');
    await b.engine.sync(USER);
    expect(server.rows('gaps', USER).length).toBe(1);
  });

  it("refuses to mix one phone's data into another account", async () => {
    await a.engine.sync(USER);
    const otherAccount = new SyncEngine(a.repo.db, new MemoryRemote(server, OTHER));
    await expectAsync(otherAccount.sync(OTHER)).toBeRejectedWithError(SyncAccountMismatchError);
    expect(server.rows('transactions', OTHER).length).toBe(0);
  });

  it('keeps raw SMS on the phone', async () => {
    await a.engine.sync(USER);
    const everything = JSON.stringify([
      server.rows('transactions', USER),
      server.rows('cards', USER),
      server.rows('merchant_rules', USER),
      server.rows('gaps', USER),
      server.rows('settlements', USER),
    ]);
    expect(everything).not.toContain('Dear Customer');
    expect(everything).not.toContain('Remaining Limit');
    await b.engine.sync(USER);
    expect(await b.repo.countRaw()).toBe(0);
    expect((await b.repo.listTxns()).every((t) => t.rawSmsId === null)).toBeTrue();
  });
});
