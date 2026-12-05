/** Dates are plain `YYYY-MM-DD` strings, handled in UTC so no time zone shifts them. */

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isRealDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function toDate(value: string): Date {
  return new Date(`${value}T00:00:00Z`);
}

function format(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(value: string, days: number): string {
  const d = toDate(value);
  d.setUTCDate(d.getUTCDate() + days);
  return format(d);
}

/** Adds months, keeping the day of the month where it exists (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(value: string, months: number): string {
  const [y, m, day] = value.split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return format(new Date(Date.UTC(year, month, Math.min(day, lastDay))));
}

export function today(): string {
  return format(new Date());
}

/** The last day notice can be given: the end date less the notice days. */
export function noticeByOf(endDate: string, noticeDays: number): string {
  return addDays(endDate, -noticeDays);
}
