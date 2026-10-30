import type { SplitwiseStatus } from './models';

// Totals per card / cycle, all integer paisa. Only PKR rows are summed, so a USD
// charge is never added to PKR totals (PLAN.md "Other formats"); foreign rows are
// counted separately and shown with their own currency.
//
// charged = every PKR charge on the card (Home tiles, totals dock)
// owed    = what the holder owes: owed_paisa of every row not marked Personal
// pending / added = the owed amount split by Splitwise status (owed = pending + added)

export interface TotalsInput {
  amountPaisa: number;
  owedPaisa: number;
  currency: string;
  splitwiseStatus: SplitwiseStatus;
}

export interface Totals {
  count: number;
  chargedPaisa: number;
  owedPaisa: number;
  pendingPaisa: number;
  addedPaisa: number;
  pendingCount: number;
  addedCount: number;
  personalCount: number;
  /** Rows that count towards Splitwise (not Personal). */
  trackedCount: number;
  foreignCount: number;
}

export function emptyTotals(): Totals {
  return {
    count: 0,
    chargedPaisa: 0,
    owedPaisa: 0,
    pendingPaisa: 0,
    addedPaisa: 0,
    pendingCount: 0,
    addedCount: 0,
    personalCount: 0,
    trackedCount: 0,
    foreignCount: 0,
  };
}

export function computeTotals(rows: readonly TotalsInput[]): Totals {
  const t = emptyTotals();
  for (const r of rows) {
    if (r.currency !== 'PKR') {
      t.foreignCount++;
      continue;
    }
    t.count++;
    t.chargedPaisa += r.amountPaisa;
    switch (r.splitwiseStatus) {
      case 'pending':
        t.pendingCount++;
        t.pendingPaisa += r.owedPaisa;
        break;
      case 'added':
        t.addedCount++;
        t.addedPaisa += r.owedPaisa;
        break;
      case 'personal':
        t.personalCount++;
        break;
    }
  }
  t.trackedCount = t.pendingCount + t.addedCount;
  t.owedPaisa = t.pendingPaisa + t.addedPaisa;
  return t;
}

/** Group rows by a key and total each group. */
export function totalsBy<T extends TotalsInput, K>(rows: readonly T[], key: (row: T) => K): Map<K, Totals> {
  const groups = new Map<K, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = groups.get(k);
    if (list) {
      list.push(r);
    } else {
      groups.set(k, [r]);
    }
  }
  const out = new Map<K, Totals>();
  for (const [k, list] of groups) {
    out.set(k, computeTotals(list));
  }
  return out;
}
