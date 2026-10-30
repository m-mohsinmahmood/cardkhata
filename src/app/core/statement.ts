import type { Cycle } from './billing-cycle';
import { cycleLabel } from './billing-cycle';
import { formatDayMonth } from './dates';
import type { Card, Settlement, Txn } from './models';
import { formatPaisa } from './money';
import { computeTotals } from './totals';

// "Share statement" (PLAN.md): a card's cycle as plain text for WhatsApp, so the
// holder sees the same list the app does.

const STATUS_MARK = { added: '✓', pending: '…', personal: '—' } as const;

export function buildStatement(card: Card, cycle: Cycle, txns: readonly Txn[], settlement: Settlement | null): string {
  const rows = [...txns].sort((a, b) => a.txnDate.localeCompare(b.txnDate) || a.receivedAt - b.receivedAt);
  const t = computeTotals(rows);
  const lines: string[] = [];
  lines.push(`*${card.holderName}* · card •••• ${card.last4}`);
  lines.push(`Cycle ${cycleLabel(cycle)}`);
  lines.push('');
  if (rows.length === 0) {
    lines.push('No charges this cycle.');
  }
  for (const r of rows) {
    const amount = `${r.currency === 'PKR' ? '' : r.currency + ' '}${formatPaisa(r.amountPaisa)}`;
    let extra = '';
    if (r.splitwiseStatus === 'personal') {
      extra = ' (personal)';
    } else if (r.owedPaisa !== r.amountPaisa) {
      extra = ` (owed ${formatPaisa(r.owedPaisa)})`;
    }
    lines.push(
      `${formatDayMonth(r.txnDate)} · ${r.merchantDisplay} · ${amount}${extra} ${STATUS_MARK[r.splitwiseStatus]}`,
    );
  }
  lines.push('');
  lines.push(`Charged: PKR ${formatPaisa(t.chargedPaisa)}`);
  lines.push(`Owed: PKR ${formatPaisa(t.owedPaisa)}`);
  lines.push(`In Splitwise: ${t.addedCount} of ${t.trackedCount}`);
  if (t.foreignCount > 0) {
    lines.push(`(${t.foreignCount} foreign-currency charge${t.foreignCount === 1 ? '' : 's'} not in the PKR totals)`);
  }
  if (settlement) {
    const diff = settlement.receivedPaisa - settlement.owedPaisa;
    lines.push(
      `Settled ${formatDayMonth(settlement.receivedOn)}: received PKR ${formatPaisa(settlement.receivedPaisa)}` +
        (diff === 0 ? ' — matches' : ` — ${diff > 0 ? 'over' : 'short'} by PKR ${formatPaisa(Math.abs(diff))}`),
    );
  }
  lines.push('✓ in Splitwise · … pending');
  return lines.join('\n');
}

/** received − owed: positive = paid more than owed, negative = still owes. */
export function settlementDifference(s: Pick<Settlement, 'owedPaisa' | 'receivedPaisa'>): number {
  return s.receivedPaisa - s.owedPaisa;
}
