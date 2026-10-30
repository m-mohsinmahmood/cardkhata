// Calendar dates are 'YYYY-MM-DD' strings. All arithmetic goes through UTC so a
// date never shifts by a day because of the phone's time zone.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface YMD {
  y: number;
  m: number; // 1-12
  d: number;
}

export function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

export function toIso({ y, m, d }: YMD): string {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

export function fromIso(iso: string): YMD {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) {
    throw new Error(`Not an ISO date: "${iso}"`);
  }
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

export function isValidYmd({ y, m, d }: YMD): boolean {
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

/** "29-10-2026" (as in BOP SMS) → "2026-10-29". Returns null for an impossible date. */
export function parseDdMmYyyy(text: string): string | null {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(text);
  if (!m) {
    return null;
  }
  const ymd = { y: Number(m[3]), m: Number(m[2]), d: Number(m[1]) };
  return isValidYmd(ymd) ? toIso(ymd) : null;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addDays(iso: string, days: number): string {
  const { y, m, d } = fromIso(iso);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return toIso({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() });
}

/** Local calendar date of a millisecond timestamp, as the phone's user sees it. */
export function isoFromTimestamp(ms: number): string {
  const t = new Date(ms);
  return toIso({ y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate() });
}

export function todayIso(now = Date.now()): string {
  return isoFromTimestamp(now);
}

function weekday(iso: string): number {
  const { y, m, d } = fromIso(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** "2026-10-25" → "25 Oct" */
export function formatDayMonth(iso: string): string {
  const { m, d } = fromIso(iso);
  return `${d} ${MONTHS[m - 1]}`;
}

/** "2026-10-25" → "Sunday, 25 Oct" (Card detail group headers) */
export function formatLongDay(iso: string): string {
  return `${WEEKDAYS[weekday(iso)]}, ${formatDayMonth(iso)}`;
}

/** "2026-10-25" → "Sun, 25 Oct 2026" (Transaction detail chip) */
export function formatShortDate(iso: string): string {
  const { y } = fromIso(iso);
  return `${WEEKDAYS[weekday(iso)].slice(0, 3)}, ${formatDayMonth(iso)} ${y}`;
}

/** Time of day from a timestamp, e.g. "8:42 pm". */
export function formatTime(ms: number): string {
  const t = new Date(ms);
  const h = t.getHours();
  const suffix = h < 12 ? 'am' : 'pm';
  return `${h % 12 === 0 ? 12 : h % 12}:${pad2(t.getMinutes())} ${suffix}`;
}

export function monthName(m: number): string {
  return MONTHS[m - 1];
}
