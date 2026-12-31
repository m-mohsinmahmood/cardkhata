import type {
  Bank,
  Card,
  CardAccount,
  CardColour,
  CardType,
  Category,
  Gap,
  GapResolution,
  MerchantAlias,
  ParseStatus,
  Settlement,
  RawSms,
  ReviewState,
  SmsSource,
  SplitwiseStatus,
  Txn,
  TxnOrigin,
} from '../core/models';
import type { ChainItem, GapFinding } from '../core/gap-check';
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
    cardAccountId: numOrNull(r['card_account_id'] ?? null),
  };
}

export function mapCardAccount(r: Row): CardAccount {
  return {
    id: num(r['id']),
    bankId: str(r['bank_id']),
    type: str(r['type']) === 'debit' ? 'debit' : 'credit',
    nickname: strOrNull(r['nickname']),
    statementDay: numOrNull(r['statement_day']),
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

export function mapGap(r: Row): Gap {
  return {
    id: num(r['id']),
    fromTxnId: num(r['from_txn_id']),
    toTxnId: num(r['to_txn_id']),
    amountPaisa: num(r['amount_paisa']),
    expectedPaisa: num(r['expected_paisa']),
    actualPaisa: num(r['actual_paisa']),
    direction: str(r['direction']) as Gap['direction'],
    resolution: str(r['resolution']) as GapResolution,
    resolvedTxnId: numOrNull(r['resolved_txn_id']),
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
  /** v2: the card account to file the card under. Omitted: the first account (v1 behaviour). */
  cardAccountId?: number;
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
    const values: SqlValue[] = [
      card.holderName.trim(),
      card.last4,
      card.colour,
      card.trackSplitwise ? 1 : 0,
      this.now(),
    ];
    const res =
      card.cardAccountId === undefined
        ? await this.db.run(
            'INSERT INTO cards (holder_name, last4, colour, track_splitwise, created_at) VALUES (?, ?, ?, ?, ?)',
            values,
          )
        : await this.db.run(
            'INSERT INTO cards (holder_name, last4, colour, track_splitwise, created_at, card_account_id) VALUES (?, ?, ?, ?, ?, ?)',
            [...values, card.cardAccountId],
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
      if (card.cardAccountId !== undefined) {
        await this.db.run('UPDATE cards SET card_account_id = ? WHERE id = ?', [card.cardAccountId, id]);
      }
      await this.db.run('UPDATE transactions SET last4 = ? WHERE card_id = ?', [card.last4, id]);
    });
  }

  // ---------- banks and card accounts (v2) ----------

  async listBanks(): Promise<Bank[]> {
    const rows = await this.db.query<Row>('SELECT id, name, short_name FROM banks ORDER BY rowid');
    return rows.map((r) => ({ id: str(r['id']), name: str(r['name']), shortName: str(r['short_name']) }));
  }

  async listCardAccounts(): Promise<CardAccount[]> {
    return (await this.db.query<Row>('SELECT * FROM card_accounts ORDER BY id')).map(mapCardAccount);
  }

  async createCardAccount(bankId: string, type: CardType): Promise<number> {
    const statementDay = Number((await this.getSetting('statement_day')) ?? 22);
    const res = await this.db.run(
      'INSERT INTO card_accounts (bank_id, type, statement_day, splitwise_tracking, created_at) VALUES (?, ?, ?, 1, ?)',
      [bankId, type, type === 'credit' && statementDay >= 1 && statementDay <= 31 ? statementDay : null, this.now()],
    );
    return res.lastId;
  }

  /** Removes card accounts that no longer hold any card. */
  async pruneEmptyCardAccounts(): Promise<void> {
    await this.db.run(
      'DELETE FROM card_accounts WHERE id NOT IN (SELECT card_account_id FROM cards WHERE card_account_id IS NOT NULL)',
    );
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

  async linkRawToTxn(txnId: number, rawSmsId: number): Promise<void> {
    await this.db.run('UPDATE transactions SET raw_sms_id = ? WHERE id = ?', [rawSmsId, txnId]);
  }

  // ---------- gaps ----------

  /** Every charge that carries a remaining limit (the chain), oldest first. */
  async listChain(): Promise<ChainItem[]> {
    const rows = await this.db.query<Row>(
      `SELECT id, currency, amount_paisa, remaining_limit_paisa, received_at FROM transactions
       WHERE remaining_limit_paisa IS NOT NULL ORDER BY received_at, id`,
    );
    return rows.map((r) => ({
      id: num(r['id']),
      currency: str(r['currency']),
      amountPaisa: num(r['amount_paisa']),
      remainingLimitPaisa: num(r['remaining_limit_paisa']),
      receivedAt: num(r['received_at']),
    }));
  }

  async listGaps(): Promise<Gap[]> {
    return (await this.db.query<Row>('SELECT * FROM gaps ORDER BY id')).map(mapGap);
  }

  async getGap(id: number): Promise<Gap | null> {
    const r = await queryOne<Row>(this.db, 'SELECT * FROM gaps WHERE id = ?', [id]);
    return r ? mapGap(r) : null;
  }

  async resolveGap(id: number, resolution: GapResolution, resolvedTxnId: number | null = null): Promise<void> {
    await this.db.run('UPDATE gaps SET resolution = ?, resolved_txn_id = ?, updated_at = ? WHERE id = ?', [
      resolution,
      resolvedTxnId,
      this.now(),
      id,
    ]);
  }

  /**
   * Make the gaps table match the current chain. A gap that still exists keeps
   * its resolution (unless its amount changed); new ones start open, or as a
   * payment when the limit went up; gaps no longer in the chain (e.g. the
   * missing SMS arrived later) are removed.
   */
  async syncGaps(findings: readonly GapFinding[]): Promise<void> {
    const now = this.now();
    await this.db.transaction(async () => {
      const existing = new Map((await this.listGaps()).map((g) => [`${g.fromTxnId}:${g.toTxnId}`, g]));
      for (const f of findings) {
        const key = `${f.fromTxnId}:${f.toTxnId}`;
        const old = existing.get(key);
        existing.delete(key);
        const fresh: GapResolution = f.direction === 'limit_up' ? 'payment' : 'open';
        if (old && old.amountPaisa === f.amountPaisa && old.direction === f.direction) {
          continue;
        }
        if (old) {
          await this.db.run(
            `UPDATE gaps SET amount_paisa = ?, expected_paisa = ?, actual_paisa = ?, direction = ?, resolution = ?,
             resolved_txn_id = NULL, updated_at = ? WHERE id = ?`,
            [f.amountPaisa, f.expectedPaisa, f.actualPaisa, f.direction, fresh, now, old.id],
          );
        } else {
          await this.db.run(
            `INSERT INTO gaps (from_txn_id, to_txn_id, amount_paisa, expected_paisa, actual_paisa, direction, resolution,
             created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [f.fromTxnId, f.toTxnId, f.amountPaisa, f.expectedPaisa, f.actualPaisa, f.direction, fresh, now, now],
          );
        }
      }
      for (const stale of existing.values()) {
        await this.db.run('DELETE FROM gaps WHERE id = ?', [stale.id]);
      }
    });
  }

  /** A deleted manual charge can no longer explain a gap: reopen it. */
  async reopenGapsResolvedBy(txnId: number): Promise<void> {
    await this.db.run(
      "UPDATE gaps SET resolution = 'open', resolved_txn_id = NULL, updated_at = ? WHERE resolved_txn_id = ?",
      [this.now(), txnId],
    );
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

  /**
   * Remember a rename (and optionally a category) for a bank merchant text and
   * apply it to every charge already stored under that text. Future charges
   * pick it up in the ingest pipeline.
   */
  async setAlias(merchantRaw: string, displayName: string, category: Category | null): Promise<number> {
    return this.db.transaction(async () => {
      await this.db.run(
        `INSERT INTO merchant_aliases (merchant_raw, display_name, category) VALUES (?, ?, ?)
         ON CONFLICT (merchant_raw) DO UPDATE SET display_name = excluded.display_name, category = excluded.category`,
        [merchantRaw, displayName, category],
      );
      const res = await this.db.run(
        `UPDATE transactions SET merchant_display = ?, category = COALESCE(?, category), updated_at = ?
         WHERE merchant_raw = ?`,
        [displayName, category, this.now(), merchantRaw],
      );
      return res.changes;
    });
  }

  async listAliases(): Promise<MerchantAlias[]> {
    const rows = await this.db.query<Row>('SELECT * FROM merchant_aliases ORDER BY display_name');
    return rows.map((r) => ({
      merchantRaw: str(r['merchant_raw']),
      displayName: str(r['display_name']),
      category: strOrNull(r['category']) as Category | null,
    }));
  }

  // ---------- settlements ----------

  async getSettlement(cardId: number, cycleEnd: string): Promise<Settlement | null> {
    const r = await queryOne<Row>(this.db, 'SELECT * FROM settlements WHERE card_id = ? AND cycle_end = ?', [
      cardId,
      cycleEnd,
    ]);
    return r
      ? {
          id: num(r['id']),
          cardId: num(r['card_id']),
          cycleEnd: str(r['cycle_end']),
          owedPaisa: num(r['owed_paisa']),
          receivedPaisa: num(r['received_paisa']),
          receivedOn: str(r['received_on']),
          createdAt: num(r['created_at']),
        }
      : null;
  }

  async settle(
    cardId: number,
    cycleEnd: string,
    owedPaisa: number,
    receivedPaisa: number,
    receivedOn: string,
  ): Promise<void> {
    await this.db.run(
      `INSERT INTO settlements (card_id, cycle_end, owed_paisa, received_paisa, received_on, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (card_id, cycle_end) DO UPDATE SET owed_paisa = excluded.owed_paisa,
         received_paisa = excluded.received_paisa, received_on = excluded.received_on`,
      [cardId, cycleEnd, owedPaisa, receivedPaisa, receivedOn, this.now()],
    );
  }

  async unsettle(cardId: number, cycleEnd: string): Promise<void> {
    await this.db.run('DELETE FROM settlements WHERE card_id = ? AND cycle_end = ?', [cardId, cycleEnd]);
  }

  /**
   * "Clear all": delete every transaction, gap, settlement and stored bank SMS.
   * Cards, merchant names and settings stay. Returns how many transactions went.
   */
  async clearActivity(): Promise<number> {
    return this.db.transaction(async () => {
      const r = await queryOne<Row>(this.db, 'SELECT COUNT(*) AS n FROM transactions');
      for (const table of ['gaps', 'settlements', 'transactions', 'raw_sms']) {
        await this.db.run(`DELETE FROM ${table}`);
      }
      return num(r?.['n'] ?? 0);
    });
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
