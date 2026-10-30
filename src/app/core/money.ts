// Money is always integer paisa (1 PKR = 100 paisa). These helpers convert to and
// from text with string arithmetic only, so no amount ever passes through a float.

const AMOUNT_RE = /^(-)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

/** "2,981.40" → 298140, "17,069" → 1706900, "-5.5" → -550. Throws on anything else. */
export function parseAmountToPaisa(text: string): number {
  const m = AMOUNT_RE.exec(text.trim());
  if (!m) {
    throw new Error(`Not an amount: "${text}"`);
  }
  const rupees = m[2].replace(/,/g, '');
  const paisa = (m[3] ?? '').padEnd(2, '0');
  const value = Number(rupees) * 100 + Number(paisa);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Amount too large: "${text}"`);
  }
  return m[1] ? -value : value;
}

/** Like parseAmountToPaisa but returns null instead of throwing (for form input). */
export function tryParseAmountToPaisa(text: string): number | null {
  try {
    return parseAmountToPaisa(text);
  } catch {
    return null;
  }
}

/** 298140 → "2,981.40"; -55000 → "-550.00". */
export function formatPaisa(paisa: number): string {
  if (!Number.isInteger(paisa)) {
    throw new Error(`Paisa must be an integer, got ${paisa}`);
  }
  const negative = paisa < 0;
  const abs = Math.abs(paisa);
  const rupees = Math.floor(abs / 100).toString();
  const cents = (abs % 100).toString().padStart(2, '0');
  const grouped = rupees.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${grouped}.${cents}`;
}

/** 298140, 'PKR' → "PKR 2,981.40". */
export function formatMoney(paisa: number, currency = 'PKR'): string {
  return `${currency} ${formatPaisa(paisa)}`;
}

/** Half of a charge, rounded to the nearest paisa (half a paisa rounds up). */
export function halfOf(paisa: number): number {
  return paisa >= 0 ? Math.floor((paisa + 1) / 2) : -Math.floor((-paisa + 1) / 2);
}

export function sumPaisa(values: readonly number[]): number {
  return values.reduce((total, v) => total + v, 0);
}
