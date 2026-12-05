/** Calendar dates as `YYYY-MM-DD` strings, computed in UTC so no time zone shifts a day. */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function toDate(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function fromDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function addDays(value: string, days: number): string {
  const dt = toDate(value);
  dt.setUTCDate(dt.getUTCDate() + days);
  return fromDate(dt);
}

/** Moves a date on by whole months, keeping the day or the month's last day when it is shorter. */
export function addMonths(value: string, months: number): string {
  const [y, m, d] = value.split("-").map(Number);
  const target = new Date(Date.UTC(y!, m! - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d!, lastDay));
  return fromDate(target);
}

/** The last day notice can be given: the end date less the notice days. */
export function noticeByOf(endDate: string, noticeDays: number): string {
  return addDays(endDate, -noticeDays);
}

/** Today in local time, as `YYYY-MM-DD`. */
export function today(): string {
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
