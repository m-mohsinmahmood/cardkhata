import { cycleForDate } from '../core/billing-cycle';
import { newManualTxn } from '../core/manual';
import { parseAmountToPaisa } from '../core/money';
import { computeTotals } from '../core/totals';
import { currentVersion, SCHEMA_VERSION } from './migrations';
import type { Repo } from './repo';
import { openTestRepo } from './testing';

describe('Repo (sql.js)', () => {
  let repo: Repo;

  beforeEach(async () => {
    repo = await openTestRepo();
  });

  afterEach(async () => {
    await repo.db.close();
  });

  it('migrates to the latest schema version', async () => {
    expect(await currentVersion(repo.db)).toBe(SCHEMA_VERSION);
    const tables = await repo.db.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    );
    expect(tables.map((t) => t.name)).toEqual(
      jasmine.arrayContaining(['cards', 'gaps', 'merchant_aliases', 'raw_sms', 'settings', 'transactions']),
    );
  });

  it('stores only the last 4 digits and rejects anything else', async () => {
    await expectAsync(
      repo.insertCard({ holderName: 'A', last4: '1234567812345678', colour: 'teal', trackSplitwise: true }),
    ).toBeRejected();
    await expectAsync(
      repo.insertCard({ holderName: 'A', last4: '78a5', colour: 'teal', trackSplitwise: true }),
    ).toBeRejected();
    // The CHECK constraint backs up the app-level check.
    await expectAsync(
      repo.db.run("INSERT INTO cards (holder_name, last4, colour, created_at) VALUES ('x', '12345', 'teal', 0)"),
    ).toBeRejected();
  });

  it('keeps last 4 unique', async () => {
    await repo.insertCard({ holderName: 'A', last4: '7855', colour: 'teal', trackSplitwise: true });
    await expectAsync(
      repo.insertCard({ holderName: 'B', last4: '7855', colour: 'violet', trackSplitwise: true }),
    ).toBeRejectedWithError(/already exists/);
  });

  it('edits a card and refuses to delete one with transactions', async () => {
    const id = await repo.insertCard({ holderName: 'Ali', last4: '1111', colour: 'teal', trackSplitwise: true });
    await repo.updateCard(id, { holderName: 'Ali Khan', last4: '1112', colour: 'ocean', trackSplitwise: false });
    const card = (await repo.getCard(id))!;
    expect(card).toEqual(
      jasmine.objectContaining({ holderName: 'Ali Khan', last4: '1112', colour: 'ocean', trackSplitwise: false }),
    );
    await repo.insertTxn(newManualTxn(card, { amountPaisa: 100, merchant: 'x', txnDate: '2026-10-25' }, 1));
    await expectAsync(repo.deleteCard(id)).toBeRejected();
  });

  it('manual charges default to Pending, or Personal on an untracked card', async () => {
    const tracked = (await repo.getCard(
      await repo.insertCard({ holderName: 'Friend', last4: '4894', colour: 'violet', trackSplitwise: true }),
    ))!;
    const own = (await repo.getCard(
      await repo.insertCard({ holderName: 'Me', last4: '9577', colour: 'graphite', trackSplitwise: false }),
    ))!;
    const a = await repo.insertTxn(
      newManualTxn(tracked, { amountPaisa: 500, merchant: 'shop', txnDate: '2026-10-25' }, 1),
    );
    const b = await repo.insertTxn(newManualTxn(own, { amountPaisa: 500, merchant: 'shop', txnDate: '2026-10-25' }, 1));
    expect((await repo.getTxn(a!))!.splitwiseStatus).toBe('pending');
    expect((await repo.getTxn(b!))!.splitwiseStatus).toBe('personal');
  });

  it('ignores a second insert with the same dedupe hash', async () => {
    const card = (await repo.getCard(
      await repo.insertCard({ holderName: 'A', last4: '7855', colour: 'teal', trackSplitwise: true }),
    ))!;
    const t = {
      ...newManualTxn(card, { amountPaisa: 100, merchant: 'x', txnDate: '2026-10-25' }, 1),
      dedupeHash: 'same',
    };
    expect(await repo.insertTxn(t)).not.toBeNull();
    expect(await repo.insertTxn(t)).toBeNull();
    expect((await repo.listTxns()).length).toBe(1);
  });

  it('updates status in bulk, owed amount and note', async () => {
    const card = (await repo.getCard(
      await repo.insertCard({ holderName: 'A', last4: '7855', colour: 'teal', trackSplitwise: true }),
    ))!;
    const ids = [];
    for (const amount of [100, 200, 300]) {
      ids.push(
        (await repo.insertTxn(newManualTxn(card, { amountPaisa: amount, merchant: 'x', txnDate: '2026-10-25' }, 1)))!,
      );
    }
    await repo.setStatus(ids.slice(0, 2), 'added');
    await repo.updateTxn(ids[2], { owedPaisa: 150, note: 'shared' });
    const rows = await repo.listTxns({ cardId: card.id });
    expect(rows.filter((r) => r.splitwiseStatus === 'added').length).toBe(2);
    expect((await repo.getTxn(ids[2]))!).toEqual(jasmine.objectContaining({ owedPaisa: 150, note: 'shared' }));
  });

  it('settings round-trip', async () => {
    expect(await repo.getSetting('statement_day')).toBeNull();
    await repo.setSetting('statement_day', '22');
    await repo.setSetting('statement_day', '25');
    expect(await repo.getSetting('statement_day')).toBe('25');
  });

  // Phase 1 gate: "three hand-entered cards show correct totals".
  it('GATE: three hand-entered cards show correct totals for the cycle', async () => {
    const entries: [string, string, string, string][] = [
      ['7855', 'SMASH BURGERS FRIES', '2,981.40', '2026-10-29'],
      ['7855', 'ARAMCO', '7,604.80', '2026-10-29'],
      ['4894', 'PAOLAS COSA NOSTRA', '17,069.00', '2026-10-25'],
      ['9577', 'ALPHA TOTAL PARCO', '11,683.00', '2026-10-25'],
      ['9577', "HARRY'S OVEN", '1,391.42', '2026-10-25'],
      ['9577', 'HEALTH ZONE PLUS PHA', '5,000.00', '2026-10-25'],
      // Previous cycle — must not leak into this cycle's totals.
      ['9577', 'OLD CHARGE', '999.99', '2026-10-22'],
    ];
    const cards = new Map<string, number>();
    for (const [last4, colour] of [
      ['7855', 'teal'],
      ['4894', 'violet'],
      ['9577', 'graphite'],
    ] as const) {
      cards.set(last4, await repo.insertCard({ holderName: `Card ${last4}`, last4, colour, trackSplitwise: true }));
    }
    for (const [last4, merchant, amount, date] of entries) {
      const card = (await repo.getCard(cards.get(last4)!))!;
      await repo.insertTxn(newManualTxn(card, { amountPaisa: parseAmountToPaisa(amount), merchant, txnDate: date }, 1));
    }

    const cycle = cycleForDate('2026-10-29', 22);
    const inCycle = await repo.listTxns({ from: cycle.start, to: cycle.end });
    const perCard = (last4: string) => computeTotals(inCycle.filter((t) => t.last4 === last4));

    expect(perCard('7855').chargedPaisa).toBe(1058620); // 10,586.20
    expect(perCard('4894').chargedPaisa).toBe(1706900); // 17,069.00
    expect(perCard('9577').chargedPaisa).toBe(1807442); // 18,074.42
    expect(perCard('7855').count).toBe(2);
    expect(perCard('9577').count).toBe(3);
    expect(computeTotals(inCycle).chargedPaisa).toBe(4572962); // PKR 45,729.62 (mockup 01 dock)
    expect(computeTotals(inCycle).count).toBe(6);
  });
});
