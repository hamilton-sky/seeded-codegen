// Literals the renderers of both backends write: a JSON string is a valid JavaScript and Python string literal with
// the same value (JSON.stringify never writes `\/`), and a number prints as JavaScript's String(n) (`1e+21`, `0.5`).

/** A string literal, in JavaScript and Python alike. */
export const str = (s: string): string => JSON.stringify(s);

/** A number literal: -0 is written 0. */
export const num = (n: number): string => (Object.is(n, -0) ? "0" : String(n));
