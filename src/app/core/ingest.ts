import type { NewTxn, Repo } from '../data/repo';
import { bodyHash, chargeDedupeHash, SAME_SMS_WINDOW_MS } from './dedupe';
import { defaultStatus } from './manual';
import type { Card, SmsSource } from './models';
import type { ParsedCharge } from './parser';
import { classifySms, DEFAULT_BANK_KEYWORD } from './parser';

// One pipeline for both capture paths (live receiver and inbox scan):
// raw SMS → keyword filter → classify → de-dupe → card match → alias → save.

export interface IncomingSms {
  /** Telephony provider _id; null for messages caught live by the receiver. */
  androidSmsId: string | null;
  sender: string | null;
  body: string;
  /** Service-centre timestamp (ms), shared by live and scanned copies. */
  sentAt: number | null;
  /** When the phone received it (ms); orders same-day charges. */
  receivedAt: number;
  source: SmsSource;
}

export interface IngestResult {
  newTxnIds: number[];
  /** Messages already stored (raw SMS or transaction). */
  duplicates: number;
  /** New messages placed in the Review inbox. */
  review: number;
  ignored: number;
  /** Messages without the bank keyword (never stored). */
  skipped: number;
  errors: string[];
}

export async function buildChargeTxn(
  repo: Repo,
  card: Card,
  c: ParsedCharge,
  rawSmsId: number,
  receivedAt: number,
): Promise<NewTxn> {
  const alias = await repo.getAlias(c.merchantRaw);
  return {
    cardId: card.id,
    last4: c.last4,
    amountPaisa: c.amountPaisa,
    owedPaisa: c.amountPaisa,
    currency: c.currency,
    merchantRaw: c.merchantRaw,
    merchantDisplay: alias?.displayName ?? c.merchantDisplay,
    category: alias?.category ?? c.category,
    city: c.city || null,
    country: c.country || null,
    txnDate: c.txnDate,
    receivedAt,
    remainingLimitPaisa: c.remainingLimitPaisa,
    rawSmsId,
    dedupeHash: chargeDedupeHash(c),
    origin: 'sms',
    splitwiseStatus: defaultStatus(card),
    note: null,
  };
}

async function ingestOne(repo: Repo, msg: IncomingSms, keyword: string, out: IngestResult): Promise<void> {
  const cls = classifySms(msg.body, keyword);
  if (cls.kind === 'not_bank') {
    out.skipped++;
    return;
  }

  // De-dupe the raw message: by Android id, else by body + time.
  const hash = bodyHash(msg.body);
  const existing =
    (msg.androidSmsId ? await repo.findRawByAndroidId(msg.androidSmsId) : null) ??
    (await repo.findRawByBodyNear(hash, msg.sentAt ?? msg.receivedAt, SAME_SMS_WINDOW_MS));
  if (existing) {
    if (msg.androidSmsId && !existing.androidSmsId) {
      await repo.setRawAndroidId(existing.id, msg.androidSmsId);
    }
    out.duplicates++;
    return;
  }

  const base = {
    androidSmsId: msg.androidSmsId,
    sender: msg.sender,
    body: msg.body,
    bodyHash: hash,
    sentAt: msg.sentAt,
    receivedAt: msg.receivedAt,
    source: msg.source,
  };

  if (cls.kind === 'ignored') {
    await repo.insertRaw({ ...base, parseStatus: 'ignored' });
    out.ignored++;
    return;
  }
  if (cls.kind === 'review') {
    await repo.insertRaw({
      ...base,
      parseStatus: 'review',
      reviewReason: 'unreadable',
      reviewLast4: cls.last4,
      reviewAmountPaisa: cls.amountPaisa,
      reviewCurrency: cls.currency,
    });
    out.review++;
    return;
  }

  const charge = cls.charge;
  const card = await repo.getCardByLast4(charge.last4);
  if (!card) {
    // An ending nobody registered: Review, with a "create card" shortcut.
    await repo.insertRaw({
      ...base,
      parseStatus: 'review',
      reviewReason: 'unknown_card',
      reviewLast4: charge.last4,
      reviewAmountPaisa: charge.amountPaisa,
      reviewCurrency: charge.currency,
    });
    out.review++;
    return;
  }

  const rawId = await repo.insertRaw({ ...base, parseStatus: 'parsed' });
  const txnId = await repo.insertTxn(await buildChargeTxn(repo, card, charge, rawId, msg.receivedAt));
  if (txnId === null) {
    out.duplicates++;
  } else {
    out.newTxnIds.push(txnId);
  }
}

/** Ingest a batch atomically, oldest first. One bad message never blocks the rest. */
export async function ingestMessages(
  repo: Repo,
  messages: readonly IncomingSms[],
  keyword = DEFAULT_BANK_KEYWORD,
): Promise<IngestResult> {
  const out: IngestResult = { newTxnIds: [], duplicates: 0, review: 0, ignored: 0, skipped: 0, errors: [] };
  const ordered = [...messages].sort((a, b) => a.receivedAt - b.receivedAt);
  await repo.db.transaction(async () => {
    for (const msg of ordered) {
      try {
        await ingestOne(repo, msg, keyword, out);
      } catch (e) {
        out.errors.push(e instanceof Error ? e.message : String(e));
      }
    }
  });
  return out;
}

/**
 * After a card is registered, charges for its ending that were waiting in Review
 * become transactions.
 */
export async function reprocessUnknownCards(repo: Repo, keyword = DEFAULT_BANK_KEYWORD): Promise<number[]> {
  const created: number[] = [];
  const open = (await repo.listOpenReview()).filter((r) => r.reviewReason === 'unknown_card');
  if (open.length === 0) {
    return created;
  }
  await repo.db.transaction(async () => {
    for (const raw of open) {
      const cls = classifySms(raw.body, keyword);
      if (cls.kind !== 'charge') {
        continue;
      }
      const card = await repo.getCardByLast4(cls.charge.last4);
      if (!card) {
        continue;
      }
      const id = await repo.insertTxn(await buildChargeTxn(repo, card, cls.charge, raw.id, raw.receivedAt));
      await repo.setRawParsed(raw.id);
      if (id !== null) {
        created.push(id);
      }
    }
  });
  return created;
}
