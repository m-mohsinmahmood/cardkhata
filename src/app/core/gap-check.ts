import type { GapDirection } from './models';

// Remaining-limit chain check (PLAN.md safety net 4). All cards share one limit,
// so in time order: previous remaining − this charge = this remaining. A shortfall
// is a charge we never saw (a Gap alert); a rise is a payment or refund, labelled
// automatically and never alerted.

export interface ChainItem {
  id: number;
  currency: string;
  amountPaisa: number;
  /** Null for hand-entered charges: they have no limit and sit outside the chain. */
  remainingLimitPaisa: number | null;
  receivedAt: number;
}

export interface GapFinding {
  fromTxnId: number;
  toTxnId: number;
  /** Always positive: the missing amount, or how much the limit went up. */
  amountPaisa: number;
  /** What `to` should have left: from.remaining − to.amount. */
  expectedPaisa: number;
  actualPaisa: number;
  direction: GapDirection;
}

export function findChainGaps(items: readonly ChainItem[]): GapFinding[] {
  const chain = items
    .filter((t) => t.remainingLimitPaisa !== null)
    .sort((a, b) => a.receivedAt - b.receivedAt || a.id - b.id);
  const gaps: GapFinding[] = [];
  for (let i = 1; i < chain.length; i++) {
    const prev = chain[i - 1];
    const cur = chain[i];
    // A foreign-currency charge was converted at a rate we don't know, so the
    // step into it can't be checked; it still anchors the next step.
    if (cur.currency !== 'PKR') {
      continue;
    }
    const expected = prev.remainingLimitPaisa! - cur.amountPaisa;
    const actual = cur.remainingLimitPaisa!;
    if (expected === actual) {
      continue;
    }
    gaps.push({
      fromTxnId: prev.id,
      toTxnId: cur.id,
      amountPaisa: Math.abs(expected - actual),
      expectedPaisa: expected,
      actualPaisa: actual,
      direction: actual < expected ? 'missing' : 'limit_up',
    });
  }
  return gaps;
}
