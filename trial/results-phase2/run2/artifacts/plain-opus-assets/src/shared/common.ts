import { z } from "zod";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Today as YYYY-MM-DD; the later of the local and the UTC date, so a purchase made "today" is never refused. */
export function todayIso(): string {
  const now = new Date();
  const local = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const utc = now.toISOString().slice(0, 10);
  return local > utc ? local : utc;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export const isoDate = z
  .string({ error: "must be a date as YYYY-MM-DD" })
  .refine(isValidIsoDate, { message: "must be a valid date as YYYY-MM-DD" });

export function text(min: number, max: number) {
  return z
    .string({ error: "is required" })
    .refine((v) => v.trim().length >= min, { message: `must be at least ${min} characters` })
    .refine((v) => v.trim().length <= max, { message: `must be at most ${max} characters` })
    .transform((v) => v.trim());
}

/** Splits a JSON field name into a label: fullName becomes "Full name". */
export function fieldLabel(name: string): string {
  const spaced = name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** The first issue of a zod error, as one message. */
export function firstIssue(error: z.ZodError): { field?: string; message: string } {
  const issue = error.issues[0];
  if (!issue) return { message: "Invalid input" };
  const field = issue.path.length > 0 ? String(issue.path[0]) : undefined;
  return { field, message: field ? `${fieldLabel(field)} ${issue.message}` : issue.message };
}

/** Every field's first issue, keyed by the field name. */
export function fieldIssues(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = issue.path.length > 0 ? String(issue.path[0]) : "_form";
    if (!out[field]) out[field] = field === "_form" ? issue.message : `${fieldLabel(field)} ${issue.message}`;
  }
  return out;
}
