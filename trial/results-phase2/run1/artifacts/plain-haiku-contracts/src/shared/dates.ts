// Calendar dates as YYYY-MM-DD strings. All arithmetic is done in UTC so that
// the server's timezone never shifts a date.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split("-").map(Number);
  return [y, m, d];
}

function format(y: number, m0: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m0 + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function isIsoDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = parts(s);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = parts(iso);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return format(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
}

// Adds whole months; a day past the end of the target month is clamped to its last day.
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = parts(iso);
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month0 = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  return format(year, month0, Math.min(d, lastDay));
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
