// Money is sent as a JSON number of euros (1200.5) and stored as whole cents.

export const MAX_ANNUAL_EUROS = 10_000_000;

export function isWholeCents(euros: number): boolean {
  return Number.isFinite(euros) && Math.abs(euros * 100 - Math.round(euros * 100)) < 1e-7;
}

export function eurosToCents(euros: number): number {
  return Math.round(euros * 100);
}

export function centsToEuros(cents: number): number {
  return cents / 100;
}
