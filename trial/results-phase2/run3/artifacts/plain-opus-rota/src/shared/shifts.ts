import { z } from "zod";
import { MAX_SHIFT_MS, zonedDateTime } from "./time.ts";

export const SHIFT_STATUSES = ["open", "cancelled"] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

export const shiftFields = {
  title: z
    .string({ error: "Title is required" })
    .trim()
    .min(3, "Title must be 3 to 80 characters")
    .max(80, "Title must be 3 to 80 characters"),
  startsAt: zonedDateTime,
  endsAt: zonedDateTime,
  cap: z
    .number({ error: "Cap must be a whole number" })
    .int("Cap must be a whole number")
    .min(1, "Cap must be 1 to 50")
    .max(50, "Cap must be 1 to 50"),
};

/** Checks a shift's times together: end after start, at most 12 hours. Returns a message or null. */
export function checkShiftTimes(startsAt: string, endsAt: string): { field: "endsAt"; message: string } | null {
  const s = Date.parse(startsAt);
  const e = Date.parse(endsAt);
  if (e <= s) return { field: "endsAt", message: "Ends at must be after starts at" };
  if (e - s > MAX_SHIFT_MS) return { field: "endsAt", message: "A shift can be no longer than 12 hours" };
  return null;
}

export const shiftCreate = z.object(shiftFields).superRefine((v, ctx) => {
  const problem = checkShiftTimes(v.startsAt, v.endsAt);
  if (problem) ctx.addIssue({ code: "custom", path: [problem.field], message: problem.message });
  if (Date.parse(v.startsAt) < Date.now()) {
    ctx.addIssue({ code: "custom", path: ["startsAt"], message: "A new shift can't start in the past" });
  }
});
export const shiftUpdate = z.object(shiftFields).partial();

export type ShiftCreate = z.infer<typeof shiftCreate>;
export type ShiftUpdate = z.infer<typeof shiftUpdate>;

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
