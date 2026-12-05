import { z } from "zod";

/** True when the number has at most two decimals. */
export function isWholeCents(n: number): boolean {
  const scaled = n * 100;
  return Math.abs(scaled - Math.round(scaled)) < 1e-7;
}

export function toCents(n: number): number {
  return Math.round(n * 100);
}

export function fromCents(c: number): number {
  return c / 100;
}

export function moneySchema(label: string, opts: { min: number; minExclusive: boolean; max: number }) {
  let s = z.number({ error: `${label} must be a number` });
  s = opts.minExclusive
    ? s.gt(opts.min, { error: `${label} must be more than ${opts.min}` })
    : s.gte(opts.min, { error: `${label} must be at least ${opts.min}` });
  return s
    .lte(opts.max, { error: `${label} must be at most ${opts.max.toLocaleString("en-US")}` })
    .refine(isWholeCents, { error: `${label} must be in whole cents (at most two decimals)` });
}

/** Turns what a user typed into a number for the schemas: keeps NaN for anything not numeric. */
export function parseNumberInput(raw: string): number {
  const t = raw.trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return Number.NaN;
  return Number(t);
}

export function todayIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
