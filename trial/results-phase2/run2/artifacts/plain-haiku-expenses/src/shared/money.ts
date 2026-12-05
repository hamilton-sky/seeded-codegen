// Money is stored as whole cents. A JSON number of euros may carry at most two decimals.

export function hasAtMostTwoDecimals(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(Math.round(value * 100 * 1e6) / 1e6);
}

export function eurosToCents(euros: number): number {
  return Math.round(euros * 100);
}

export function centsToEuros(cents: number): number {
  return cents / 100;
}
