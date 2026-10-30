// De-duplication keys (PLAN.md "Never missing a transaction", net 3).
//
// A charge can arrive twice — from the live receiver and from the inbox scan.
// raw_sms rows are matched by Android SMS id, or by body hash + sent time when
// the live receiver didn't know the id yet. Transactions are unique on a hash of
// card, amount, currency, date, merchant and remaining limit: two identical
// burgers on the same day still differ by remaining limit, so both are kept.

/** cyrb53: a fast, well-distributed 53-bit string hash, returned as hex. */
export function hash53(text: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export function normalizeBody(body: string): string {
  return body.replace(/\s+/g, ' ').trim();
}

export function bodyHash(body: string): string {
  return hash53(normalizeBody(body));
}

export interface ChargeKey {
  last4: string;
  amountPaisa: number;
  currency: string;
  txnDate: string;
  merchantRaw: string;
  remainingLimitPaisa: number;
}

export function chargeDedupeHash(c: ChargeKey): string {
  return `sms:${hash53(
    [
      c.last4,
      c.amountPaisa,
      c.currency,
      c.txnDate,
      c.merchantRaw.replace(/\s+/g, ' ').trim().toUpperCase(),
      c.remainingLimitPaisa,
    ].join('|'),
  )}`;
}

/**
 * Live and scanned copies of one SMS carry the same service-centre timestamp but
 * the receiver can't know the inbox id. Two copies with the same body within
 * this window are the same message.
 */
export const SAME_SMS_WINDOW_MS = 2 * 60 * 1000;
