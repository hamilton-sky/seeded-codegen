import { z } from "zod";

// A calendar date written YYYY-MM-DD (rejects 2026-02-30).
export const isoDate = z.string().refine((s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}, "must be a date as YYYY-MM-DD");

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
