// Domain types shared by the data layer and the screens. Amounts are integer paisa.

export const CARD_COLOURS = ['teal', 'violet', 'graphite', 'indigo', 'ocean'] as const;
export type CardColour = (typeof CARD_COLOURS)[number];

export const CARD_COLOUR_NAMES: Record<CardColour, string> = {
  teal: 'Teal',
  violet: 'Violet',
  graphite: 'Graphite',
  indigo: 'Indigo',
  ocean: 'Ocean',
};

export type SplitwiseStatus = 'pending' | 'added' | 'personal';
export type TxnOrigin = 'sms' | 'manual';
export type Category = 'food' | 'fuel' | 'pharmacy' | 'fee' | 'other';

export const CATEGORY_NAMES: Record<Category, string> = {
  food: 'Food',
  fuel: 'Fuel',
  pharmacy: 'Pharmacy',
  fee: 'Bank fee',
  other: 'Other',
};

export interface Card {
  id: number;
  holderName: string;
  last4: string;
  colour: CardColour;
  trackSplitwise: boolean;
  createdAt: number;
  /** The card account (bank, type, shared limit) this card belongs to (v2). */
  cardAccountId: number | null;
}

export type CardType = 'credit' | 'debit';

export interface Bank {
  id: string;
  name: string;
  shortName: string;
}

/** One limit and one bill, shared by a primary card and its supplementaries (v2). */
export interface CardAccount {
  id: number;
  bankId: string;
  type: CardType;
  nickname: string | null;
  statementDay: number | null;
}

export interface Txn {
  id: number;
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
  splitwiseExpenseId: string | null;
  note: string | null;
  createdAt: number;
  updatedAt: number;
}

export type ParseStatus = 'parsed' | 'review' | 'ignored';
export type SmsSource = 'live' | 'scan' | 'manual';
export type ReviewState = 'open' | 'resolved' | 'dismissed';

export interface RawSms {
  id: number;
  androidSmsId: string | null;
  sender: string | null;
  body: string;
  bodyHash: string;
  sentAt: number | null;
  receivedAt: number;
  parseStatus: ParseStatus;
  source: SmsSource;
  reviewState: ReviewState | null;
  /** Card ending and amount the classifier could still read from a review message. */
  reviewLast4: string | null;
  reviewAmountPaisa: number | null;
  reviewCurrency: string | null;
  /** Why the message is in Review: 'unknown_card' or 'unreadable'. */
  reviewReason: 'unknown_card' | 'unreadable' | null;
}

export type GapDirection = 'missing' | 'limit_up';
export type GapResolution = 'open' | 'manual_txn' | 'payment' | 'fee' | 'refund' | 'dismissed';

export interface Gap {
  id: number;
  fromTxnId: number;
  toTxnId: number;
  amountPaisa: number;
  expectedPaisa: number;
  actualPaisa: number;
  direction: GapDirection;
  resolution: GapResolution;
  resolvedTxnId: number | null;
}

export interface MerchantAlias {
  merchantRaw: string;
  displayName: string;
  category: Category | null;
}

export interface Settlement {
  id: number;
  cardId: number;
  cycleEnd: string;
  owedPaisa: number;
  receivedPaisa: number;
  receivedOn: string;
  createdAt: number;
}
