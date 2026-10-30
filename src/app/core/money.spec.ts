import { formatMoney, formatPaisa, halfOf, parseAmountToPaisa, tryParseAmountToPaisa } from './money';

describe('money', () => {
  it('parses SMS amounts to integer paisa', () => {
    expect(parseAmountToPaisa('2,981.40')).toBe(298140);
    expect(parseAmountToPaisa('17,069.00')).toBe(1706900);
    expect(parseAmountToPaisa('300,203.49')).toBe(30020349);
    expect(parseAmountToPaisa('1,391.42')).toBe(139142);
    expect(parseAmountToPaisa('5000')).toBe(500000);
    expect(parseAmountToPaisa('5.5')).toBe(550);
    expect(parseAmountToPaisa('0.07')).toBe(7);
    expect(parseAmountToPaisa('-250')).toBe(-25000);
  });

  it('does not drift where floats would (0.1 + 0.2 style amounts)', () => {
    expect(parseAmountToPaisa('0.29')).toBe(29);
    expect(parseAmountToPaisa('1,005.15')).toBe(100515);
    expect(parseAmountToPaisa('4.35')).toBe(435);
  });

  it('rejects text that is not an amount', () => {
    expect(() => parseAmountToPaisa('')).toThrow();
    expect(() => parseAmountToPaisa('1,23.00')).toThrow();
    expect(() => parseAmountToPaisa('12.345')).toThrow();
    expect(() => parseAmountToPaisa('abc')).toThrow();
    expect(tryParseAmountToPaisa('PKR 10')).toBeNull();
  });

  it('formats paisa with thousands separators', () => {
    expect(formatPaisa(298140)).toBe('2,981.40');
    expect(formatPaisa(4572962)).toBe('45,729.62');
    expect(formatPaisa(887800)).toBe('8,878.00');
    expect(formatPaisa(7)).toBe('0.07');
    expect(formatPaisa(0)).toBe('0.00');
    expect(formatPaisa(-55000)).toBe('-550.00');
    expect(formatMoney(887800)).toBe('PKR 8,878.00');
    expect(() => formatPaisa(1.5)).toThrow();
  });

  it('round-trips', () => {
    for (const text of ['250,595.87', '253,577.27', '1.00', '999,999.99']) {
      expect(formatPaisa(parseAmountToPaisa(text))).toBe(text);
    }
  });

  it('halves to the nearest paisa', () => {
    expect(halfOf(139142)).toBe(69571); // Harry's Oven 1,391.42 → 695.71 (mockup 02)
    expect(halfOf(101)).toBe(51);
    expect(halfOf(-101)).toBe(-51);
    expect(halfOf(0)).toBe(0);
  });
});
