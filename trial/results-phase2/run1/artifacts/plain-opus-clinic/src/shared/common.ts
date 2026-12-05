import { z } from "zod";

export const fullName = z
  .string({ error: "Full name is required" })
  .trim()
  .min(1, "Full name is required")
  .max(200, "Full name may be at most 200 characters");

export const phone = z
  .string({ error: "Phone is required" })
  .trim()
  .min(1, "Phone is required")
  .max(40, "Phone may be at most 40 characters")
  .regex(/^\+?[0-9][0-9 ().-]*$/, "Phone may hold only digits, spaces and + ( ) . -");

const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/i;

/** A date-time that says which time zone it is in, like 2031-04-10T09:30:00Z or 2031-04-10T10:30:00+01:00. */
export const zonedDateTime = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .regex(ZONED, `${label} must be a date-time with a time zone, like 2031-04-10T09:30:00Z`)
    .refine((v) => !Number.isNaN(Date.parse(v)), `${label} is not a valid date-time`);

export function isZonedDateTime(v: string): boolean {
  return ZONED.test(v.trim()) && !Number.isNaN(Date.parse(v));
}
