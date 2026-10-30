import type {
  Card,
  CardColour,
  Category,
  MerchantAlias,
  ParseStatus,
  RawSms,
  ReviewState,
  SmsSource,
  SplitwiseStatus,
  Txn,
  TxnOrigin,
} from '../core/models';
import { CARD_COLOURS } from '../core/models';
import { queryOne } from './db';
import type { SqlDb, SqlValue } from './db';

// All SQL lives here. Rows come back snake_case and are mapped to the camelCase
// domain types in core/models.ts.

type Row = Record<string, SqlValue>;

const str = (v: SqlValue): string => (v === null ? '' : String(v));
const strOrNull = (v: SqlValue): string | null => (v === null ? null : String(v));
const num = (v: SqlValue): number => Number(v);
const numOrNull = (v: SqlValue): number | null => (v === null ? null : Number(v));

export function mapCard(r: Row): Card {
  return {
    id: num(r['id']),
    holderName: str(r['holder_name']),
    last4: str(r['last4']),
    colour: (CARD_COLOURS as readonly string[]).includes(str(r['colour'])) ? (str(r['colour']) as CardColour) : 'teal',
    trackSplitwise: num(r['track_splitwise']) === 1,
    createdAt: num(r['created_at']),
  };
}

export function mapTxn(r: Row): Txn {
  return {
    id: num(r['id']),
    cardId: num(r['card_id']),
    last4: str(r['last4']),
    amountPaisa: num(r['amount_paisa']),
    owedPaisa: num(r['owed_paisa']),
    currency: str(r['currency']),
    merchantRaw: str(r['merchant_raw']),
    merchantDisplay: str(r['merchant_display']),
    category: str(r['category']) as Category,
    city: strOrNull(r['city']),
    country: strOrNull(r['country']),
    txnDate: str(r['txn_date']),
    receivedAt: num(r['received_at']),
    remainingLimitPaisa: numOrNull(r['remaining_limit_paisa']),
    rawSmsId: numOrNull(r['raw_sms_id']),
    dedupeHash: str(r['dedupe_hash']),
    origin: str(r['origin']) as TxnOrigin,
    splitwiseStatus: str(r['splitwise_status']) as SplitwiseStatus,
    splitwiseExpenseId: strOrNull(r['splitwise_expense_id']),
    note: strOrNull(r['note']),
    createdAt: num(r['created_at']),
    updatedAt: num(r['updated_at']),
  };
}

export function mapRawSms(r: Row): RawSms {
  return {
    id: num(r['id']),
    androidSmsId: strOrNull(r['android_sms_id']),
    sender: strOrNull(r['sender']),
    body: str(r['body']),
    bodyHash: str(r['body_hash']),
    sentAt: numOrNull(r['sent_at']),
    receivedAt: num(r['received_at']),
    parseStatus: str(r['parse_status']) as ParseStatus,
    source: str(r['source']) as SmsSource,
    reviewState: strOrNull(r['review_state']) as ReviewState | null,
    reviewLast4: strOrNull(r['review_last4']),
    reviewAmountPaisa: numOrNull(r['review_amount_paisa']),
    reviewCurrency: strOrNull(r['review_currency']),
    reviewReason: strOrNull(r['review_reason']) as RawSms['reviewReason'],
  };
}

export interface NewRawSms {
  androidSmsId: string | null;
  sender: string | null;
  body: string;
  bodyHash: string;
  sentAt: number | null;
  receivedAt: number;
  parseStatus: ParseStatus;
  source: SmsSource;
  reviewReason?: RawSms['reviewReason'];
  reviewLast4?: string | null;
  reviewAmountPaisa?: number | null;
  reviewCurrency?: string | null;
}

export interface NewCard {
  holderName: string;
  last4: string;
  colour: CardColour;
  trackSplitwise: boolean;
}

export interface NewTxn {
  cardId: number;
  last4: string;
  amountPaisa: number;
  owedPaisa: number;
  currency: string;
  merchantRaw: string;
  merchantDisplay: string;
  category: Category;
  city: string | null;
  country: string | null;
  txnDate: string;
  receivedAt: number;
  remainingLimitPaisa: number | null;
  rawSmsId: number | null;
  dedupeHash: string;
  origin: TxnOrigin;
  splitwiseStatus: SplitwiseStatus;
  note: string | null;
}

export type TxnPatch = Partial<
  Pick<
    Txn,
    | 'cardId'
    | 'last4'
    | 'amountPaisa'
    | 'owedPaisa'
    | 'currency'
    | 'merchantDisplay'
    | 'category'
    | 'city'
    | 'txnDate'
    | 'splitwiseStatus'
    | 'splitwiseExpenseId'
    | 'note'
  >
>;

const TXN_COLUMNS: Record<keyof TxnPatch, string> = {
  cardId: 'card_id',
  last4: 'last4',
  amountPaisa: 'amount_paisa',
  owedPaisa: 'owed_paisa',
  currency: 'currency',
  merchantDisplay: 'merchant_display',
  category: 'category',
  city: 'city',
  txnDate: 'txn_date',
  splitwiseStatus: 'splitwise_status',
  splitwiseExpenseId: 'splitwise_expense_id',
  note: 'note',
};

export interface TxnFilter {
  cardId?: number;
  from?: string;
  to?: string;
  status?: SplitwiseStatus;
}

export function isValidLast4(last4: string): boolean {
  return /^\d{4}$/.test(last4);
}

export class Repo {
  constructor(
    readonly db: SqlDb,
    private readonly now: () => number = Date.now,
  ) {}

  // ---------- cards ----------

  async listCards(): Promise<Card[]> {
    return (await this.db.query<Row>('SELECT * FROM cards ORDER BY created_at, id')).map(mapCard);
  }

  async getCard(id: number): Promise<Card | null> {
    const r = await queryOne<Row>(this.db, 'SELECT * FROM cards WHERE id = ?', [id]);
    return r ? mapCard(r) : null;
  }

  async getCardByLast4(last4: string): Promise<Card | null> {
    const r = await queryOne<Row>(this.db, 'SELECT * FROM cards WHERE last4 = ?', [last4]);
    return r ? mapCard(r) : null;
  }

  async insertCard(card: NewCard): Promise<number> {
    if (!isValidLast4(card.last4)) {
      throw new Error('Last 4 must be exactly four digits');
    }
    if (await this.getCardByLast4(card.last4)) {
      throw new Error(`A card ending ${card.last4} already exists`);
    }
    const res = await this.db.run(
      'INSERT INTO cards (holder_name, last4, colour, track_splitwise, created_at) VALUES (?, ?, ?, ?, ?)',
      [card.holderName.trim(), card.last4, card.colour, card.trackSplitwise ? 1 : 0, this.now()],
    );
    return res.lastId;
  }

  async updateCard(id: number, card: NewCard): Promise<void> {
    if (!isValidLast4(card.last4)) {
      throw new Error('Last 4 must be exactly four digits');
    }
    const clash = await this.getCardByLast4(card.last4);
    if (clash && clash.id !== id) {
      throw new Error(`A card ending ${card.last4} already exists`);
    }
    await this.db.transaction(async () => {
      await this.db.run('UPDATE cards SET holder_name = ?, last4 = ?, colour = ?, track_splitwise = ? WHERE id = ?', [
        card.holderName.trim(),
        card.last4,
        card.colour,
        card.trackSplitwise ? 1 : 0,
        id,
      ]);
      await this.db.run('UPDATE transactions SET last4 = ? WHERE card_id = ?', [card.last4, id]);
    });
  }

  async countTxnsForCard(cardId: number): Promise<number> {
    const r = await queryOne<Row>(this.db, 'SELECT COUNT(*) AS n FROM transactions WHERE card_id = ?', [cardId]);
    return num(r?.['n'] ?? 0);
  }

  /** Deletes a card with no transactions. Cards with history cannot be deleted. */
  async deleteCard(id: number): Promise<void> {
    if ((await this.countTxnsForCard(id)) > 0) {
      throw new Error('This card has transactions and cannot be deleted');
    }
    await this.db.run('DELETE FROM cards WHERE id = ?', [id]);
  }

  // ---------- transactions ----------

  /** Inserts a transaction; returns null when its dedupe hash is already stored. */
  async insertTxn(t: NewTxn): Promise<number | null> {
    const now = this.now();
    const res = await this.db.run(
      `INSERT INTO transactions (card_id, last4, amount_paisa, owed_paisa, currency, merchant_raw, merchant_display,
        category, city, country, txn_date, received_at, remaining_limit_paisa, raw_sms_id, dedupe_hash, origin,
        splitwise_status, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (dedupe_hash) DO NOTHING`,
      [
        t.cardId,
        t.last4,
        t.amountPaisa,
        t.owedPaisa,
        t.currency,
        t.merchantRaw,
        t.merchantDisplay,
        t.category,
        t.city,
        t.country,
        t.txnDate,
        t.receivedAt,
        t.remainingLimitPaisa,
        t.rawSmsId,
        t.dedupeHash,
        t.origin,
        t.splitwiseStatus,
        t.note,
        now,
        now,
      ],
    );
    return res.changes > 0 ? res.lastId : null;
  }

  async getTxn(id: number): Promise<Txn | null> {
    const r = await queryOne<Row>(this.db, 'SELECT * FROM transactions WHERE id = ?', [id]);
    return r ? mapTxn(r) : null;
  }

  async findTxnByRawSmsId(rawSmsId: number): Promise<Txn | null> {
    const r = await queryOne<Row>(this.db, 'SELECT * FROM transactions WHERE raw_sms_id = ?', [rawSmsId]);
    return r ? mapTxn(r) : null;
  }

  async findRawBySentAt(sentAt: number): Promise<RawSms | null> {
    const r = await queryOne<Row>(this.db, 'SELECT * FROM raw_sms WHERE sent_at = ? ORDER BY id DESC LIMIT 1', [
      sentAt,
    ]);
    return r ? mapRawSms(r) : null;
  }

  async findTxnByDedupeHash(hash: string): Promise<Txn | null> {
    const r = await queryOne<Row>(this.db, 'SELECT * FROM transactions WHERE dedupe_hash = ?', [hash]);
    return r ? mapTxn(r) : null;
  }

  async updateTxn(id: number, patch: TxnPatch): Promise<void> {
    const keys = (Object.keys(patch) as (keyof TxnPatch)[]).filter((k) => patch[k] !== undefined);
    if (keys.length === 0) {
      return;
    }
    const sets = keys.map((k) => `${TXN_COLUMNS[k]} = ?`).join(', ');
    const values = keys.map((k) => patch[k] as SqlValue);
    await this.db.run(`UPDATE transactions SET ${sets}, updated_at = ? WHERE id = ?`, [...values, this.now(), id]);
  }

  async setStatus(ids: readonly number[], status: SplitwiseStatus): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    const marks = ids.map(() => '?').join(', ');
    await this.db.run(`UPDATE transactions SET splitwise_status = ?, updated_at = ? WHERE id IN (${marks})`, [
      status,
      this.now(),
      ...ids,
    ]);
  }

  async deleteTxn(id: number): Promise<void> {
    await this.db.run('DELETE FROM transactions WHERE id = ?', [id]);
  }

  async listTxns(filter: TxnFilter = {}): Promise<Txn[]> {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (filter.cardId !== undefined) {
      where.push('card_id = ?');
      params.push(filter.cardId);
    }
    if (filter.from) {
      where.push('txn_date >= ?');
      params.push(filter.from);
    }
    if (filter.to) {
      where.push('txn_date <= ?');
      params.push(filter.to);
    }
    if (filter.status) {
      where.push('splitwise_status = ?');
      params.push(filter.status);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await this.db.query<Row>(
      `SELECT * FROM transactions ${clause} ORDER BY txn_date DESC, received_at DESC, id DESC`,
      params,
    );
    return rows.map(mapTxn);
  }

  /** Remaining limit from the most recent SMS charge (shared across all cards). */
  async latestRemainingLimit(): Promise<number | null> {
    const r = await queryOne<Row>(
      this.db,
      `SELECT remaining_limit_paisa FROM transactions WHERE remaining_limit_paisa IS NOT NULL
       ORDER BY received_at DESC, id DESC LIMIT 1`,
    );
    return r ? num(r['remaining_limit_paisa']) : null;
  }

  async txnDateRange(): Promise<{ min: string; max: string } | null> {
    const r = await queryOne<Row>(this.db, 'SELECT MIN(txn_date) AS min, MAX(txn_date) AS max FROM transactions');
    return r && r['min'] !== null ? { min: str(r['min']), max: str(r['max']) } : null;
  }

  // ---------- raw SMS ----------

  async getRawSms(id: number): Promise<RawSms | null> {
    const r = await queryOne<Row>(this.db, 'SELECT * FROM raw_sms WHERE id = ?', [id]);
    return r ? mapRawSms(r) : null;
  }

  async findRawByAndroidId(androidSmsId: string): Promise<RawSms | null> {
    const r = await queryOne<Row>(this.db, 'SELECT * FROM raw_sms WHERE android_sms_id = ?', [androidSmsId]);
    return r ? mapRawSms(r) : null;
  }

  /** Same body received within `windowMs` of `at` (sent time if known, else received time). */
  async findRawByBodyNear(bodyHash: string, at: number, windowMs: number): Promise<RawSms | null> {
    const r = await queryOne<Row>(
      this.db,
      `SELECT * FROM raw_sms WHERE body_hash = ? AND ABS(COALESCE(sent_at, received_at) - ?) <= ?
       ORDER BY id LIMIT 1`,
      [bodyHash, at, windowMs],
    );
    return r ? mapRawSms(r) : null;
  }

  async insertRaw(raw: NewRawSms): Promise<number> {
    const res = await this.db.run(
      `INSERT INTO raw_sms (android_sms_id, sender, body, body_hash, sent_at, received_at, parse_status, source,
        review_state, review_reason, review_last4, review_amount_paisa, review_currency, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        raw.androidSmsId,
        raw.sender,
        raw.body,
        raw.bodyHash,
        raw.sentAt,
        raw.receivedAt,
        raw.parseStatus,
        raw.source,
        raw.parseStatus === 'review' ? 'open' : null,
        raw.reviewReason ?? null,
        raw.reviewLast4 ?? null,
        raw.reviewAmountPaisa ?? null,
        raw.reviewCurrency ?? null,
        this.now(),
      ],
    );
    return res.lastId;
  }

  async setRawAndroidId(id: number, androidSmsId: string): Promise<void> {
    await this.db.run('UPDATE raw_sms SET android_sms_id = ? WHERE id = ? AND android_sms_id IS NULL', [
      androidSmsId,
      id,
    ]);
  }

  async setRawParsed(id: number): Promise<void> {
    await this.db.run("UPDATE raw_sms SET parse_status = 'parsed', review_state = 'resolved' WHERE id = ?", [id]);
  }

  async setReviewState(id: number, state: ReviewState): Promise<void> {
    await this.db.run('UPDATE raw_sms SET review_state = ? WHERE id = ?', [state, id]);
  }

  async listOpenReview(): Promise<RawSms[]> {
    const rows = await this.db.query<Row>(
      "SELECT * FROM raw_sms WHERE parse_status = 'review' AND review_state = 'open' ORDER BY received_at DESC, id DESC",
    );
    return rows.map(mapRawSms);
  }

  async countRaw(): Promise<number> {
    const r = await queryOne<Row>(this.db, 'SELECT COUNT(*) AS n FROM raw_sms');
    return num(r?.['n'] ?? 0);
  }

  // ---------- merchant aliases ----------

  async getAlias(merchantRaw: string): Promise<MerchantAlias | null> {
    const r = await queryOne<Row>(this.db, 'SELECT * FROM merchant_aliases WHERE merchant_raw = ?', [merchantRaw]);
    return r
      ? {
          merchantRaw: str(r['merchant_raw']),
          displayName: str(r['display_name']),
          category: strOrNull(r['category']) as Category | null,
        }
      : null;
  }

  // ---------- settings ----------

  async getSetting(key: string): Promise<string | null> {
    const r = await queryOne<Row>(this.db, 'SELECT value FROM settings WHERE key = ?', [key]);
    return r ? str(r['value']) : null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    await this.db.run(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      [key, value],
    );
  }

  async allSettings(): Promise<Record<string, string>> {
    const rows = await this.db.query<Row>('SELECT key, value FROM settings');
    return Object.fromEntries(rows.map((r) => [str(r['key']), str(r['value'])]));
  }
}
