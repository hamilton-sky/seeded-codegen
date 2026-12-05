import { z } from "zod";

/** A date-time that says its zone (`Z` or an offset). A time with no zone is refused. */
export const isoDateTime = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

export const MAX_SHIFT_MS = 12 * 60 * 60 * 1000;

/** The rule every shift's times follow, shared by the server and the UI forms. */
export function shiftTimeError(startsAt: Date, endsAt: Date): string | null {
  if (!(endsAt.getTime() > startsAt.getTime())) return "ends at must be after starts at";
  if (endsAt.getTime() - startsAt.getTime() > MAX_SHIFT_MS) return "a shift can be at most 12 hours long";
  return null;
}

export type ApiError = { error: string };
