// Money is stored as whole cents; these helpers convert and check euro amounts.

export function hasAtMostTwoDecimals(euros: number): boolean {
  const cents = euros * 100;
  return Math.abs(cents - Math.round(cents)) < 1e-6;
}

export function toCents(euros: number): number {
  return Math.round(euros * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isRealDate(day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
