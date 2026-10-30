import { halfOf } from './money';
import type { SplitwiseStatus } from './models';
import { computeTotals, totalsBy } from './totals';

const row = (amountPaisa: number, splitwiseStatus: SplitwiseStatus, owedPaisa = amountPaisa, currency = 'PKR') => ({
  amountPaisa,
  owedPaisa,
  splitwiseStatus,
  currency,
});

describe('totals (integer paisa)', () => {
  it('reproduces the Card 9577 numbers in mockup 02', () => {
    const t = computeTotals([
      row(500000, 'pending'), // Health Zone Plus Pha
      row(139142, 'added', halfOf(139142)), // Harry's Oven, shared → owed 695.71
      row(1168300, 'added'), // Alpha Total Parco
    ]);
    expect(t.chargedPaisa).toBe(1807442); // 18,074.42
    expect(t.owedPaisa).toBe(1737871); // 17,378.71 owed by holder
    expect(t.pendingPaisa).toBe(500000); // 5,000.00 pending in Splitwise
    expect(t.addedPaisa).toBe(1237871);
    expect(t.addedCount).toBe(2);
    expect(t.trackedCount).toBe(3); // "2 of 3 in Splitwise"
  });

  it('owed = pending + added and Personal rows owe nothing', () => {
    const t = computeTotals([row(100000, 'personal'), row(250050, 'pending'), row(10, 'added')]);
    expect(t.chargedPaisa).toBe(350060);
    expect(t.owedPaisa).toBe(250060);
    expect(t.owedPaisa).toBe(t.pendingPaisa + t.addedPaisa);
    expect(t.personalCount).toBe(1);
    expect(t.trackedCount).toBe(2);
  });

  it('never adds a foreign-currency charge to PKR totals', () => {
    const t = computeTotals([row(298140, 'pending'), row(1999, 'pending', 1999, 'USD')]);
    expect(t.chargedPaisa).toBe(298140);
    expect(t.count).toBe(1);
    expect(t.foreignCount).toBe(1);
  });

  it('stays exact over thousands of rows', () => {
    const rows = Array.from({ length: 5000 }, () => row(10, 'pending')); // 0.10 each
    expect(computeTotals(rows).chargedPaisa).toBe(50000); // exactly 500.00
  });

  it('groups per card', () => {
    const rows = [
      { ...row(298140, 'pending'), cardId: 1 },
      { ...row(760480, 'added'), cardId: 1 },
      { ...row(1706900, 'pending'), cardId: 2 },
    ];
    const byCard = totalsBy(rows, (r) => r.cardId);
    expect(byCard.get(1)?.chargedPaisa).toBe(1058620); // 10,586.20
    expect(byCard.get(2)?.chargedPaisa).toBe(1706900); // 17,069.00
  });
});
