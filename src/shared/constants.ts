// Constants the generated apps share across languages.

/**
 * Postgres `integer` is 32-bit: the zod schemas bound integers to this range (a value outside it would fail in the
 * database instead of with a 400) and counters never leave it, whatever the spec says. The Python app keeps the bound.
 */
export const INT_MIN = -2147483648;
export const INT_MAX = 2147483647;
