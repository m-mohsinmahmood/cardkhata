import type { Category } from './models';

/** Collapse whitespace and upper-case: the key merchant aliases are stored under. */
export function normalizeMerchant(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().toUpperCase();
}

// A word with no vowels is treated as an abbreviation and kept upper-case
// ("LHR CANT" → "LHR Cant", "KFC" → "KFC").
function titleWord(word: string): string {
  const letters = word.replace(/[^A-Za-z]/g, '');
  if (letters.length > 0 && letters.length <= 4 && !/[aeiouy]/i.test(letters)) {
    return word.toUpperCase();
  }
  const lower = word.toLowerCase();
  const first = lower.search(/[a-z]/);
  return first < 0 ? lower : lower.slice(0, first) + lower.charAt(first).toUpperCase() + lower.slice(first + 1);
}

/** "SMASH BURGERS FRIES" → "Smash Burgers Fries", "HARRY'S OVEN" → "Harry's Oven". */
export function titleCase(text: string): string {
  return text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).map(titleWord).join(' ');
}

// Whole-word keywords, so "ALPHA" never matches the pharmacy keyword "PHA".
const CATEGORY_WORDS: [Category, RegExp][] = [
  ['fuel', /\b(PARCO|PSO|SHELL|TOTAL|ARAMCO|ATTOCK|HASCOL|BYCO|PETROL|PETROLEUM|FUEL|FILLING|CNG)\b/],
  ['pharmacy', /\b(PHA|PHARM\w*|MEDICAL|MEDICOS?|CHEMISTS?|DRUGS?|CLINIC|HOSPITAL|LAB|LABS)\b/],
  [
    'food',
    /\b(BURGERS?|FRIES|PIZZA|OVEN|CAFE|COFFEE|KFC|MCDONALDS?|RESTAURANT|FOOD|FOODS|BAKERY|BAKERS|GRILL|BBQ|KITCHEN|DHABA|TEA|CHAI|SWEETS|BISTRO|DINER|SUSHI|SHAWARMA|BIRYANI|KARAHI|TIKKA|STEAK|DONUTS?)\b/,
  ],
];

/** Best guess from the merchant text; the user can override it with an alias. */
export function guessCategory(merchantRaw: string): Category {
  const text = normalizeMerchant(merchantRaw).replace(/'/g, '');
  for (const [category, re] of CATEGORY_WORDS) {
    if (re.test(text)) {
      return category;
    }
  }
  return 'other';
}
