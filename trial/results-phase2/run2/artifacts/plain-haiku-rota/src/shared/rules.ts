// Rules shared by the server and the UI.
export const MAX_SHIFT_MS = 12 * 60 * 60 * 1000;

// Returns a message when the window is not valid, otherwise null.
export function windowProblem(startsAt: Date, endsAt: Date): string | null {
  if (endsAt.getTime() <= startsAt.getTime()) return "endsAt must be after startsAt";
  if (endsAt.getTime() - startsAt.getTime() > MAX_SHIFT_MS) return "a shift can be at most 12 hours long";
  return null;
}

// Two shifts clash when they overlap; one may start the minute the other ends.
export function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}
