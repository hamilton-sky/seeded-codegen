import { z } from "zod";

export const SHIFT_STATUSES = ["open", "cancelled"] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];
export const MAX_SHIFT_MS = 12 * 60 * 60 * 1000;

const title = z
  .string({ error: "Title is required" })
  .trim()
  .min(3, { error: "Title must be 3 to 80 characters" })
  .max(80, { error: "Title must be 3 to 80 characters" });

/** A date-time that names its zone: `2031-05-03T09:00:00Z` or `...+02:00`. */
export const zonedDateTime = (label: string) =>
  z.iso.datetime({
    offset: true,
    error: (iss) =>
      iss.input === undefined
        ? `${label} is required`
        : `${label} must be a date-time with a time zone, like 2031-05-03T09:00:00Z`,
  });

const cap = z
  .number({ error: (iss) => (iss.input === undefined ? "Cap is required" : "Cap must be a whole number") })
  .int({ error: "Cap must be a whole number" })
  .min(1, { error: "Cap must be 1 to 50" })
  .max(50, { error: "Cap must be 1 to 50" });

export const shiftFields = {
  title,
  startsAt: zonedDateTime("Starts at"),
  endsAt: zonedDateTime("Ends at"),
  cap,
};

/** Checks that apply to a whole shift's times (after a change is merged in). */
export function shiftTimesProblem(startsAt: string | Date, endsAt: string | Date): { field: "endsAt"; message: string } | null {
  const s = new Date(startsAt).getTime();
  const e = new Date(endsAt).getTime();
  if (!(e > s)) return { field: "endsAt", message: "Ends at must be after starts at" };
  if (e - s > MAX_SHIFT_MS) return { field: "endsAt", message: "A shift can be at most 12 hours long" };
  return null;
}

export const shiftCreateSchema = z
  .object(shiftFields)
  .superRefine((v, ctx) => {
    const p = shiftTimesProblem(v.startsAt, v.endsAt);
    if (p) ctx.addIssue({ code: "custom", path: [p.field], message: p.message });
  });

export const shiftUpdateSchema = z.object({
  title: title.optional(),
  startsAt: zonedDateTime("Starts at").optional(),
  endsAt: zonedDateTime("Ends at").optional(),
  cap: cap.optional(),
});

export type ShiftCreate = z.infer<typeof shiftCreateSchema>;
export type ShiftUpdate = z.infer<typeof shiftUpdateSchema>;

export type Shift = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  cap: number;
  filled: number;
  spotsLeft: number;
  status: ShiftStatus;
};
