import type { NewTxn } from '../data/repo';
import { guessCategory, normalizeMerchant, titleCase } from './merchant';
import type { Card, Category, SplitwiseStatus } from './models';

export interface ManualTxnInput {
  amountPaisa: number;
  merchant: string;
  txnDate: string;
  currency?: string;
  category?: Category;
  note?: string | null;
  city?: string | null;
}

/** New charges start Pending, or Personal on a card not tracked for Splitwise. */
export function defaultStatus(card: Pick<Card, 'trackSplitwise'>): SplitwiseStatus {
  return card.trackSplitwise ? 'pending' : 'personal';
}

function randomId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A hand-entered charge (no SMS, so no remaining limit and a unique dedupe key). */
export function newManualTxn(card: Card, input: ManualTxnInput, receivedAt: number): NewTxn {
  const merchantRaw = normalizeMerchant(input.merchant);
  return {
    cardId: card.id,
    last4: card.last4,
    amountPaisa: input.amountPaisa,
    owedPaisa: input.amountPaisa,
    currency: input.currency ?? 'PKR',
    merchantRaw,
    merchantDisplay: titleCase(input.merchant),
    category: input.category ?? guessCategory(merchantRaw),
    city: input.city ?? null,
    country: null,
    txnDate: input.txnDate,
    receivedAt,
    remainingLimitPaisa: null,
    rawSmsId: null,
    dedupeHash: `manual:${randomId()}`,
    origin: 'manual',
    splitwiseStatus: defaultStatus(card),
    note: input.note ?? null,
  };
}
