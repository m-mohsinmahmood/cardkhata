import type { Repo } from '../data/repo';
import { addFixtureCards, fixtureMessages, openTestRepo } from '../data/testing';
import type { ChainItem } from './gap-check';
import { findChainGaps } from './gap-check';
import { ingestMessages } from './ingest';
import { formatMoney } from './money';

const item = (id: number, amount: number, limit: number | null, t: number, currency = 'PKR'): ChainItem => ({
  id,
  currency,
  amountPaisa: amount,
  remainingLimitPaisa: limit,
  receivedAt: t,
});

describe('remaining-limit chain check', () => {
  it('finds nothing when every step chains to the paisa', () => {
    expect(
      findChainGaps([item(1, 500000, 30020349, 1), item(2, 139142, 29881207, 2), item(3, 1168300, 28712907, 3)]),
    ).toEqual([]);
  });

  it('reports a shortfall as a missing charge', () => {
    expect(findChainGaps([item(1, 100, 10000, 1), item(2, 500, 9000, 2)])).toEqual([
      { fromTxnId: 1, toTxnId: 2, amountPaisa: 500, expectedPaisa: 9500, actualPaisa: 9000, direction: 'missing' },
    ]);
  });

  it('labels a rise as limit_up (payment / refund)', () => {
    const [g] = findChainGaps([item(1, 100, 10000, 1), item(2, 500, 59500, 2)]);
    expect(g.direction).toBe('limit_up');
    expect(g.amountPaisa).toBe(50000);
  });

  it('orders by received time, not by id or input order', () => {
    expect(findChainGaps([item(2, 500, 9500, 20), item(1, 100, 10000, 10)])).toEqual([]);
  });

  it('skips hand-entered charges (no limit) and the step into a foreign-currency charge', () => {
    expect(
      findChainGaps([
        item(1, 100, 10000, 1),
        item(9, 777, null, 2),
        item(2, 1999, 6000, 3, 'USD'),
        item(3, 1000, 5000, 4),
      ]),
    ).toEqual([]);
  });
});

describe('gap check on the PLAN.md fixtures', () => {
  let repo: Repo;

  beforeEach(async () => {
    repo = await openTestRepo();
    await addFixtureCards(repo);
    await ingestMessages(repo, fixtureMessages());
  });

  afterEach(async () => {
    await repo.db.close();
  });

  it('GATE: reports exactly PKR 8,878.00 between Paolas and Aramco and nothing else', async () => {
    const gaps = findChainGaps(await repo.listChain());
    expect(gaps.length).toBe(1);
    const [g] = gaps;
    const from = (await repo.getTxn(g.fromTxnId))!;
    const to = (await repo.getTxn(g.toTxnId))!;
    expect(g.direction).toBe('missing');
    expect(g.amountPaisa).toBe(887800);
    expect(formatMoney(g.amountPaisa)).toBe('PKR 8,878.00');
    expect(from.merchantRaw).toBe('PAOLAS COSA NOSTRA');
    expect(to.merchantRaw).toBe('ARAMCO');
    expect(g.expectedPaisa).toBe(26245527); // 262,455.27 (mockup 04)
    expect(g.actualPaisa).toBe(25357727); // 253,577.27
    expect(from.txnDate).toBe('2026-10-25');
    expect(to.txnDate).toBe('2026-10-29');
  });

  it('stores the gap open, and keeps a resolution across re-checks', async () => {
    await repo.syncGaps(findChainGaps(await repo.listChain()));
    let [g] = await repo.listGaps();
    expect(g.resolution).toBe('open');
    await repo.resolveGap(g.id, 'dismissed');
    await repo.syncGaps(findChainGaps(await repo.listChain()));
    [g] = await repo.listGaps();
    expect(g.resolution).toBe('dismissed');
  });

  it('closes the gap by itself when the missing SMS turns up later', async () => {
    await repo.syncGaps(findChainGaps(await repo.listChain()));
    expect((await repo.listGaps()).length).toBe(1);
    // The inbox had it: PKR 8,878.00 on 27 Oct, limit 270,060.07 − 8,878.00 = 261,182.07.
    await ingestMessages(repo, [
      {
        androidSmsId: '500',
        sender: 'BOP',
        body: 'Dear Customer, your BOP Credit Card ending 4894  has been charged for PKR 8,878.00  on 27-10-2026  at DAEWOO EXPRESS         LAHORE         PK .Remaining Limit: 261,182.07',
        sentAt: Date.UTC(2026, 9, 27, 12, 0),
        receivedAt: Date.UTC(2026, 9, 27, 12, 0),
        source: 'scan',
      },
    ]);
    // Paolas 270,060.07 → 261,182.07 → Aramco 253,577.27 now chains exactly.
    const after = findChainGaps(await repo.listChain());
    expect(after).toEqual([]);
    await repo.syncGaps(after);
    expect(await repo.listGaps()).toEqual([]);
  });

  it('a payment (limit going up) is labelled automatically and never alerts', async () => {
    await ingestMessages(repo, [
      {
        androidSmsId: '600',
        sender: 'BOP',
        body: 'Dear Customer, your BOP Credit Card ending 7855  has been charged for PKR 100.00  on 30-10-2026  at TEA STALL              LAHORE         PK .Remaining Limit: 300,495.87',
        sentAt: Date.UTC(2026, 9, 30, 9, 0),
        receivedAt: Date.UTC(2026, 9, 30, 9, 0),
        source: 'scan',
      },
    ]);
    await repo.syncGaps(findChainGaps(await repo.listChain()));
    const gaps = await repo.listGaps();
    const up = gaps.filter((g) => g.direction === 'limit_up');
    expect(up.length).toBe(1);
    expect(up[0].amountPaisa).toBe(5000000); // 50,000.00 paid in
    expect(up[0].resolution).toBe('payment');
    expect(gaps.filter((g) => g.resolution === 'open').length).toBe(1); // still only the 8,878 gap
  });
});
