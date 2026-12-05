import { z } from "zod";

export const ROLES = ["reception", "practitioner", "manager"] as const;
export type Role = (typeof ROLES)[number];

export const PAGE_SIZE_DEFAULT = 20;
export const PAGE_SIZE_MAX = 100;

const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i;

/** A date-time that says its time zone, such as 2031-04-10T09:30:00Z or 2031-04-10T10:30:00+01:00. */
export const zonedDateTime = z
  .string({ error: "Required" })
  .regex(ZONED, "Must be a date and time with a time zone, such as 2031-04-10T09:30:00Z")
  .refine((s) => !Number.isNaN(Date.parse(s)), "Is not a real date and time");
