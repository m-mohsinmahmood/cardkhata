import { cycleForDate, cycleLabel, isInCycle, listCycles, shiftCycle } from './billing-cycle';
import { formatLongDay, formatShortDate, parseDdMmYyyy } from './dates';

describe('billing cycle (statement day 22 → 23rd–22nd)', () => {
  it('puts the 23rd in the cycle ending next month', () => {
    expect(cycleForDate('2026-10-23', 22)).toEqual({ start: '2026-10-23', end: '2026-11-22' });
  });

  it('puts the 22nd in the cycle ending that day', () => {
    expect(cycleForDate('2026-10-22', 22)).toEqual({ start: '2026-09-23', end: '2026-10-22' });
  });

  it('matches PLAN.md: 23 Sep – 22 Oct', () => {
    const c = cycleForDate('2026-10-01', 22);
    expect(cycleLabel(c)).toBe('23 Sep – 22 Oct');
  });

  it('labels the fixtures cycle like the mockups (23 Oct – 22 Nov)', () => {
    for (const d of ['2026-10-25', '2026-10-29']) {
      expect(cycleLabel(cycleForDate(d, 22))).toBe('23 Oct – 22 Nov');
    }
  });

  it('crosses the year boundary', () => {
    expect(cycleForDate('2026-12-30', 22)).toEqual({ start: '2026-12-23', end: '2027-01-22' });
    expect(cycleForDate('2027-01-05', 22)).toEqual({ start: '2026-12-23', end: '2027-01-22' });
  });

  it('clamps a statement day past the end of a short month', () => {
    expect(cycleForDate('2027-02-28', 31)).toEqual({ start: '2027-02-01', end: '2027-02-28' });
    expect(cycleForDate('2027-03-01', 31)).toEqual({ start: '2027-03-01', end: '2027-03-31' });
    expect(cycleForDate('2028-02-29', 30)).toEqual({ start: '2028-01-31', end: '2028-02-29' });
  });

  it('re-groups instantly when the statement day changes', () => {
    expect(cycleForDate('2026-10-25', 22).end).toBe('2026-11-22');
    expect(cycleForDate('2026-10-25', 25).end).toBe('2026-10-25');
    expect(cycleForDate('2026-10-25', 1).end).toBe('2026-11-01');
  });

  it('every date belongs to exactly one cycle', () => {
    const c = cycleForDate('2026-10-25', 22);
    expect(isInCycle('2026-10-23', c)).toBeTrue();
    expect(isInCycle('2026-11-22', c)).toBeTrue();
    expect(isInCycle('2026-10-22', c)).toBeFalse();
    expect(isInCycle('2026-11-23', c)).toBeFalse();
    expect(shiftCycle(c, -1, 22)).toEqual({ start: '2026-09-23', end: '2026-10-22' });
    expect(shiftCycle(c, 2, 22)).toEqual({ start: '2026-12-23', end: '2027-01-22' });
  });

  it('lists cycles newest first for the switcher', () => {
    const cycles = listCycles('2026-08-30', '2026-10-29', 22);
    expect(cycles.map(cycleLabel)).toEqual(['23 Oct – 22 Nov', '23 Sep – 22 Oct', '23 Aug – 22 Sep']);
  });

  it('rejects an impossible statement day', () => {
    expect(() => cycleForDate('2026-10-25', 0)).toThrow();
    expect(() => cycleForDate('2026-10-25', 32)).toThrow();
  });
});

describe('dates', () => {
  it('parses dd-mm-yyyy from SMS', () => {
    expect(parseDdMmYyyy('29-10-2026')).toBe('2026-10-29');
    expect(parseDdMmYyyy('31-02-2026')).toBeNull();
    expect(parseDdMmYyyy('2026-10-29')).toBeNull();
  });

  it('formats like the mockups', () => {
    expect(formatLongDay('2026-10-25')).toBe('Sunday, 25 Oct');
    expect(formatShortDate('2026-10-25')).toBe('Sun, 25 Oct 2026');
  });
});
