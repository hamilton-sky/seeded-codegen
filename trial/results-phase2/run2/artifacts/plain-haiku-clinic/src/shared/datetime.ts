import { z } from "zod";

// A date-time that must carry its own zone: 2031-04-10T09:30:00Z or 2031-04-10T10:30:00+01:00.
const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export function parseZoned(text: string): Date | null {
  if (!ZONED.test(text)) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

export const zonedDateTime = z
  .string()
  .refine((s) => parseZoned(s) !== null, "must be a date-time with a time zone, such as 2031-04-10T09:30:00Z")
  .transform((s) => parseZoned(s) as Date);
