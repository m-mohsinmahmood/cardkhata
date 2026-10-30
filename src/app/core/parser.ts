import { parseDdMmYyyy } from './dates';
import { guessCategory, normalizeMerchant, titleCase } from './merchant';
import type { Category } from './models';
import { parseAmountToPaisa, tryParseAmountToPaisa } from './money';

// BOP credit-card SMS parser (PLAN.md "Message parser"). One regex reads all six
// fields; the location block is then split into merchant / city / country.

export const DEFAULT_BANK_KEYWORD = 'BOP Credit Card';

export const CHARGE_RE =
  /Card\s+ending\s+(\d{4})\s+has\s+been\s+(?:charged|debited)\s+for\s+([A-Z]{3})\s+([\d,]+(?:\.\d{1,2})?)\s+on\s+(\d{2}-\d{2}-\d{4})\s+at\s+(.+?)\s*\.\s*Remaining\s+Limit:\s*([\d,]+(?:\.\d{1,2})?)/i;

/** Refunds, reversals and payment confirmations are ignored in version 1. */
const NON_CHARGE_RE = /\b(refund(?:ed)?|revers(?:ed|al)|credited|payment|paid|received|cashback)\b/i;
const ENDING_RE = /ending\s+(?:with\s+)?(\d{4})/i;
const AMOUNT_RE = /\b([A-Z]{3})\s*([\d,]+(?:\.\d{1,2})?)/;

// Fixed widths of the location block seen in every sample: merchant 23, city 15, country 2.
const MERCHANT_WIDTH = 23;
const CITY_WIDTH = 15;
const COUNTRY_WIDTH = 2;

export interface Location {
  merchant: string;
  city: string;
  country: string;
}

export interface ParsedCharge {
  last4: string;
  currency: string;
  amountPaisa: number;
  /** YYYY-MM-DD */
  txnDate: string;
  locationRaw: string;
  /** Upper-case, single-spaced merchant text: the merchant-alias key. */
  merchantRaw: string;
  merchantDisplay: string;
  city: string;
  country: string;
  category: Category;
  remainingLimitPaisa: number;
}

export type Classification =
  | { kind: 'not_bank' }
  | { kind: 'charge'; charge: ParsedCharge }
  | { kind: 'ignored'; reason: 'non_charge' | 'no_card_or_amount' }
  | { kind: 'review'; last4: string; currency: string | null; amountPaisa: number | null };

/**
 * Split "SMASH BURGERS FRIES    LAHORE         PK" into its parts. Runs of 2+
 * spaces separate the fields; when a long merchant name leaves a single space,
 * fall back to the fixed 23 / 15 / 2 widths.
 */
export function splitLocation(block: string): Location {
  const trimmed = block.replace(/\s+$/, '');
  const parts = trimmed.trim().split(/\s{2,}/);
  if (parts.length >= 3) {
    const country = parts[parts.length - 1];
    const city = parts[parts.length - 2];
    return { merchant: parts.slice(0, -2).join(' '), city, country };
  }
  if (trimmed.length >= MERCHANT_WIDTH + CITY_WIDTH + 1) {
    const merchant = trimmed.slice(0, MERCHANT_WIDTH).trim();
    const city = trimmed.slice(MERCHANT_WIDTH, MERCHANT_WIDTH + CITY_WIDTH).trim();
    const country = trimmed.slice(MERCHANT_WIDTH + CITY_WIDTH, MERCHANT_WIDTH + CITY_WIDTH + COUNTRY_WIDTH).trim();
    if (merchant && /^[A-Za-z]{2}$/.test(country)) {
      return { merchant, city, country };
    }
  }
  // Unknown layout: keep everything as the merchant, peel off a trailing country code.
  const m = /^(.*\S)\s+([A-Z]{2})$/.exec(trimmed.trim());
  return m ? { merchant: m[1], city: '', country: m[2] } : { merchant: trimmed.trim(), city: '', country: '' };
}

export function parseCharge(body: string): ParsedCharge | null {
  const m = CHARGE_RE.exec(body);
  if (!m) {
    return null;
  }
  const txnDate = parseDdMmYyyy(m[4]);
  const amount = tryParseAmountToPaisa(m[3]);
  const limit = tryParseAmountToPaisa(m[6]);
  if (!txnDate || amount === null || limit === null) {
    return null;
  }
  const loc = splitLocation(m[5]);
  const merchantRaw = normalizeMerchant(loc.merchant);
  return {
    last4: m[1],
    currency: m[2].toUpperCase(),
    amountPaisa: amount,
    txnDate,
    locationRaw: m[5],
    merchantRaw,
    merchantDisplay: titleCase(loc.merchant),
    city: titleCase(loc.city),
    country: loc.country.toUpperCase(),
    category: guessCategory(merchantRaw),
    remainingLimitPaisa: limit,
  };
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Only messages containing the bank keyword are considered, whatever the sender ID. */
export function isBankMessage(body: string, keyword = DEFAULT_BANK_KEYWORD): boolean {
  return collapse(body).includes(collapse(keyword));
}

export function classifySms(body: string, keyword = DEFAULT_BANK_KEYWORD): Classification {
  if (!isBankMessage(body, keyword)) {
    return { kind: 'not_bank' };
  }
  const charge = parseCharge(body);
  if (charge) {
    return { kind: 'charge', charge };
  }
  if (NON_CHARGE_RE.test(body)) {
    return { kind: 'ignored', reason: 'non_charge' };
  }
  const ending = ENDING_RE.exec(body);
  const amount = AMOUNT_RE.exec(body);
  if (ending && amount) {
    // Names a card and an amount but doesn't fit the pattern: a new wording for a
    // charge must land in Review rather than be dropped.
    let amountPaisa: number | null = null;
    try {
      amountPaisa = parseAmountToPaisa(amount[2]);
    } catch {
      amountPaisa = null;
    }
    return { kind: 'review', last4: ending[1], currency: amount[1].toUpperCase(), amountPaisa };
  }
  return { kind: 'ignored', reason: 'no_card_or_amount' };
}
