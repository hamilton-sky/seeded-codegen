import { z } from "zod";

/** A date-time that must say its time zone, e.g. 2031-05-03T09:00:00Z. */
export const zonedDateTime = z.iso.datetime({ offset: true });

export const SHIFT_MAX_MS = 12 * 60 * 60 * 1000;
