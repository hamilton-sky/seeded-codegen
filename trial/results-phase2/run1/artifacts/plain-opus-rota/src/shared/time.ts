import { z } from "zod";

const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/i;

/** True for an ISO date-time that names its zone (Z or an offset). */
export function isZonedDateTime(value: string): boolean {
  return ZONED.test(value) && !Number.isNaN(Date.parse(value));
}

/** A date-time string with a zone, e.g. 2031-05-03T09:00:00Z. */
export const zonedDateTime = z
  .string({ error: "must be a date-time with a time zone" })
  .trim()
  .refine(isZonedDateTime, { error: "must be a date-time with a time zone, like 2031-05-03T09:00:00Z" });

/** Formats a date in UTC, ending in Z, dropping zero milliseconds. */
export function toUtc(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toISOString().replace(".000Z", "Z");
}

export const MAX_SHIFT_MS = 12 * 60 * 60 * 1000;
