import { z } from "zod";

const zoned = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/i;

/** A date-time that names its time zone, such as 2031-05-03T09:00:00Z or 2031-05-03T11:00:00+02:00. */
export const zonedDateTime = z
  .string({ error: "must be a date-time with a time zone" })
  .trim()
  .refine((v) => zoned.test(v), { message: "must be a date-time with a time zone, like 2031-05-03T09:00:00Z" })
  .refine((v) => !Number.isNaN(Date.parse(v)), { message: "is not a valid date-time" });

/** ISO string in UTC, without milliseconds when they are zero. */
export function toUtc(d: Date): string {
  return d.toISOString().replace(".000Z", "Z");
}

export const MAX_SHIFT_MS = 12 * 60 * 60 * 1000;
