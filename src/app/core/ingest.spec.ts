import type { Repo } from '../data/repo';
import { addFixtureCards, fixtureMessages, openTestRepo } from '../data/testing';
import { ingestMessages, reprocessUnknownCards } from './ingest';

describe('ingest pipeline', () => {
  let repo: Repo;

  beforeEach(async () => {
    repo = await openTestRepo();
  });

  afterEach(async () => {
    await repo.db.close();
  });

  it('imports the six fixtures as six transactions on the right cards', async () => {
    await addFixtureCards(repo);
    const res = await ingestMessages(repo, fixtureMessages());
    expect(res.newTxnIds.length).toBe(6);
    expect(res.errors).toEqual([]);
    const txns = await repo.listTxns();
    expect(txns.map((t) => `${t.last4} ${t.merchantDisplay} ${t.amountPaisa}`).sort()).toEqual(
      [
        '4894 Paolas Cosa Nostra 1706900',
        '7855 Aramco 760480',
        '7855 Smash Burgers Fries 298140',
        "9577 Harry's Oven 139142",
        '9577 Alpha Total Parco 1168300',
        '9577 Health Zone Plus Pha 500000',
      ].sort(),
    );
    expect(txns.every((t) => t.splitwiseStatus === 'pending' && t.origin === 'sms' && t.rawSmsId !== null)).toBeTrue();
  });

  it('GATE: re-scanning the whole inbox imports zero duplicates', async () => {
    await addFixtureCards(repo);
    await ingestMessages(repo, fixtureMessages());
    const again = await ingestMessages(repo, fixtureMessages());
    expect(again.newTxnIds).toEqual([]);
    expect(again.duplicates).toBe(6);
    expect((await repo.listTxns()).length).toBe(6);
    expect(await repo.countRaw()).toBe(6);
  });

  it('stores a charge caught live and by the inbox scan once, and back-fills the Android id', async () => {
    await addFixtureCards(repo);
    const live = fixtureMessages('live');
    const scan = fixtureMessages('scan').map((m) => ({ ...m, receivedAt: m.receivedAt + 3000 }));
    expect((await ingestMessages(repo, [live[0]])).newTxnIds.length).toBe(1);
    const res = await ingestMessages(repo, scan);
    expect(res.newTxnIds.length).toBe(5);
    expect(res.duplicates).toBe(1);
    expect((await repo.listTxns()).length).toBe(6);
    expect(await repo.countRaw()).toBe(6);
    expect((await repo.findRawByAndroidId('100'))?.source).toBe('live');
  });

  it('keeps two identical charges on the same day (they differ by remaining limit)', async () => {
    await addFixtureCards(repo);
    const burger = (limit: string, id: string, t: number) => ({
      androidSmsId: id,
      sender: 'BOP',
      body: `Dear Customer, your BOP Credit Card ending 7855  has been charged for PKR 2,981.40  on 29-10-2026  at SMASH BURGERS FRIES    LAHORE         PK .Remaining Limit: ${limit}`,
      sentAt: t,
      receivedAt: t,
      source: 'scan' as const,
    });
    const res = await ingestMessages(repo, [
      burger('250,595.87', '1', 1_000_000),
      burger('247,614.47', '2', 1_100_000),
    ]);
    expect(res.newTxnIds.length).toBe(2);
  });

  it('dedupes the same message re-delivered with a different inbox id', async () => {
    await addFixtureCards(repo);
    const [m] = fixtureMessages();
    await ingestMessages(repo, [m]);
    const res = await ingestMessages(repo, [{ ...m, androidSmsId: '999', sentAt: m.sentAt! + 10 * 60 * 1000 }]);
    // Different id and outside the raw window, but the charge hash still matches.
    expect(res.newTxnIds).toEqual([]);
    expect((await repo.listTxns()).length).toBe(1);
  });

  it('sends an unregistered ending to Review and files it once the card is added', async () => {
    const res = await ingestMessages(repo, fixtureMessages());
    expect(res.review).toBe(6);
    expect((await repo.listOpenReview()).every((r) => r.reviewReason === 'unknown_card')).toBeTrue();
    await repo.insertCard({ holderName: 'Card 9577', last4: '9577', colour: 'graphite', trackSplitwise: false });
    const created = await reprocessUnknownCards(repo);
    expect(created.length).toBe(3);
    expect((await repo.listOpenReview()).length).toBe(3);
    // Untracked card → Personal.
    expect((await repo.listTxns()).every((t) => t.splitwiseStatus === 'personal')).toBeTrue();
  });

  it('never stores messages without the bank keyword, and records refunds as ignored', async () => {
    await addFixtureCards(repo);
    const res = await ingestMessages(repo, [
      { androidSmsId: '1', sender: 'X', body: 'Your OTP is 4455', sentAt: 1, receivedAt: 1, source: 'scan' },
      {
        androidSmsId: '2',
        sender: 'BOP',
        body: 'Dear Customer, PKR 5,000.00 has been refunded to your BOP Credit Card ending 9577.',
        sentAt: 2,
        receivedAt: 2,
        source: 'scan',
      },
      {
        androidSmsId: '3',
        sender: 'BOP',
        body: 'Dear Customer, your BOP Credit Card ending 7855 was used for PKR 1,250.00 at FOODPANDA on 03-11-2026.',
        sentAt: 3,
        receivedAt: 3,
        source: 'scan',
      },
    ]);
    expect(res).toEqual(jasmine.objectContaining({ skipped: 1, ignored: 1, review: 1, newTxnIds: [] }));
    expect(await repo.countRaw()).toBe(2); // the refund and the review message, not the OTP
    const review = await repo.listOpenReview();
    expect(review.length).toBe(1);
    expect(review[0]).toEqual(
      jasmine.objectContaining({ reviewReason: 'unreadable', reviewLast4: '7855', reviewAmountPaisa: 125000 }),
    );
  });
});
