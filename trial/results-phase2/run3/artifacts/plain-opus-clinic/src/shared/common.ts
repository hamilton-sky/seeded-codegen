import { z } from "zod";

/** A date-time that always names its zone: `Z` or an offset like `+01:00`. */
export const ZONED_DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|z|[+-]\d{2}:?\d{2})$/;

export function isZonedDateTime(value: string): boolean {
  const m = ZONED_DATE_TIME.exec(value);
  if (!m) return false;
  const [, y, mo, d, h, mi, s] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  if (month < 1 || month > 12) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > daysInMonth) return false;
  if (Number(h) > 23 || Number(mi) > 59 || (s !== undefined && Number(s) > 59)) return false;
  return !Number.isNaN(Date.parse(normalizeOffset(value)));
}

/** Date.parse wants `+01:00`, so turn `+0100` into it. */
export function normalizeOffset(value: string): string {
  return value.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
}

export function zonedDateTime(label: string) {
  return z
    .string({ error: `${label} is required` })
    .refine(isZonedDateTime, {
      message: `${label} must be a date-time with a time zone, like 2031-04-10T09:30:00Z or 2031-04-10T10:30:00+01:00`,
    });
}

/** UTC ISO string ending in Z, without milliseconds when they are zero. */
export function toUtcIso(date: Date): string {
  return date.toISOString().replace(".000Z", "Z");
}

export function requiredText(label: string, max: number) {
  return z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);
}

export function phoneField(label = "Phone") {
  return requiredText(label, 40).regex(
    /^\+?[0-9][0-9 ().\-]{2,}$/,
    `${label} must be a phone number, like +351 912 345 678`,
  );
}

/** An optional text: missing, null or "" means none. */
export function optionalText(label: string, max: number) {
  return z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z
      .string({ error: `${label} must be text` })
      .trim()
      .max(max, `${label} must be at most ${max} characters`)
      .nullable()
      .optional(),
  );
}

export function optionalEmail(label = "Email") {
  return z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z
      .string({ error: `${label} must be text` })
      .trim()
      .max(254, `${label} must be at most 254 characters`)
      .pipe(z.email(`${label} must be an email address`))
      .nullable()
      .optional(),
  );
}

/** The first problem of a zod error, as one readable message. */
export function firstIssueMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid input";
  return issue.message;
}

/** Map of field name to its first message. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "");
    if (key && !(key in out)) out[key] = issue.message;
  }
  return out;
}
