import { addDays, daysInMonth, formatDayMonth, fromIso, toIso } from './dates';

// A billing cycle is computed from the statement day, never stored (PLAN.md
// "Offline data model"). With statement day 22 a cycle runs 23 Sep – 22 Oct.
// Short months clamp the statement day: day 31 in February ends on the 28th/29th.

export interface Cycle {
  /** First day, inclusive (YYYY-MM-DD). */
  start: string;
  /** Statement day, inclusive (YYYY-MM-DD). Also the cycle's identity. */
  end: string;
}

export const DEFAULT_STATEMENT_DAY = 22;

function statementDate(y: number, m: number, statementDay: number): string {
  // Normalise month overflow (m may be 0 or 13 while stepping).
  const t = new Date(Date.UTC(y, m - 1, 1));
  const yy = t.getUTCFullYear();
  const mm = t.getUTCMonth() + 1;
  return toIso({ y: yy, m: mm, d: Math.min(statementDay, daysInMonth(yy, mm)) });
}

function assertStatementDay(day: number): void {
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    throw new Error(`Statement day must be 1-31, got ${day}`);
  }
}

function cycleEndingIn(y: number, m: number, statementDay: number): Cycle {
  const end = statementDate(y, m, statementDay);
  const start = addDays(statementDate(y, m - 1, statementDay), 1);
  return { start, end };
}

/** The cycle that contains a calendar date. */
export function cycleForDate(iso: string, statementDay = DEFAULT_STATEMENT_DAY): Cycle {
  assertStatementDay(statementDay);
  const { y, m } = fromIso(iso);
  const thisMonth = cycleEndingIn(y, m, statementDay);
  return iso <= thisMonth.end ? thisMonth : cycleEndingIn(y, m + 1, statementDay);
}

/** The cycle `steps` cycles after (positive) or before (negative) the given one. */
export function shiftCycle(cycle: Cycle, steps: number, statementDay = DEFAULT_STATEMENT_DAY): Cycle {
  const { y, m } = fromIso(cycle.end);
  return cycleEndingIn(y, m + steps, statementDay);
}

export function isInCycle(iso: string, cycle: Cycle): boolean {
  return iso >= cycle.start && iso <= cycle.end;
}

/** "23 Oct – 22 Nov" */
export function cycleLabel(cycle: Cycle): string {
  return `${formatDayMonth(cycle.start)} – ${formatDayMonth(cycle.end)}`;
}

/** Cycles from the one containing `fromIso` up to the one containing `toIso`, newest first. */
export function listCycles(fromIso: string, toIso: string, statementDay = DEFAULT_STATEMENT_DAY): Cycle[] {
  const first = cycleForDate(fromIso, statementDay);
  let current = cycleForDate(toIso, statementDay);
  const cycles: Cycle[] = [];
  while (current.end >= first.end) {
    cycles.push(current);
    current = shiftCycle(current, -1, statementDay);
  }
  return cycles;
}
