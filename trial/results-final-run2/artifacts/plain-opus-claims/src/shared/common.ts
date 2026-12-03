import { z } from "zod";

export const ROLES = ["adjuster", "finance", "manager"] as const;
export type Role = (typeof ROLES)[number];

export const requiredText = z.string({ error: "Required" }).trim().min(1, "Required");

export const reference = (what: string) =>
  z.string({ error: `Choose a ${what}` }).trim().min(1, `Choose a ${what}`);

export const money = z.number({ error: "Must be a number" });

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isRealDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export const isoDate = z
  .string({ error: "Use a date like 2026-01-31" })
  .refine(isRealDate, "Use a date like 2026-01-31");

/** Rounds away floating point noise (3 × 19.99 = 59.97, not 59.970000000000006). */
export function roundMoney(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** One line describing the first problem zod found. */
export function describeZodError(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid input";
  const where = issue.path.map(String).join(".");
  return where ? `${where}: ${issue.message}` : issue.message;
}

/** The first message for each top-level field. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? String(issue.path[0]) : "";
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
