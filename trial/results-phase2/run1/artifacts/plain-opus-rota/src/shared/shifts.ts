import { z } from "zod";
import { MAX_SHIFT_MS, zonedDateTime } from "./time.ts";

export const SHIFT_STATUSES = ["open", "cancelled"] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

export const shiftFields = {
  title: z
    .string({ error: "Title is required" })
    .trim()
    .min(3, { error: "Title must be 3 to 80 characters" })
    .max(80, { error: "Title must be 3 to 80 characters" }),
  startsAt: zonedDateTime,
  endsAt: zonedDateTime,
  cap: z
    .number({ error: "Cap must be a whole number" })
    .int({ error: "Cap must be a whole number" })
    .min(1, { error: "Cap must be 1 to 50" })
    .max(50, { error: "Cap must be 1 to 50" }),
};

/** Problems with a shift's times, or null. `isNew` also refuses a start in the past. */
export function shiftTimeProblem(
  startsAt: string,
  endsAt: string,
  isNew: boolean,
  now = Date.now(),
): { field: "startsAt" | "endsAt"; message: string } | null {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  if (isNew && start < now) return { field: "startsAt", message: "A new shift can't start in the past" };
  if (end <= start) return { field: "endsAt", message: "A shift must end after it starts" };
  if (end - start > MAX_SHIFT_MS) return { field: "endsAt", message: "A shift can be no longer than 12 hours" };
  return null;
}

export const shiftCreate = z.object(shiftFields).superRefine((v, ctx) => {
  const problem = shiftTimeProblem(v.startsAt, v.endsAt, true);
  if (problem) ctx.addIssue({ code: "custom", path: [problem.field], message: problem.message });
});

export const shiftUpdate = z.object({
  title: shiftFields.title.optional(),
  startsAt: shiftFields.startsAt.optional(),
  endsAt: shiftFields.endsAt.optional(),
  cap: shiftFields.cap.optional(),
});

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
