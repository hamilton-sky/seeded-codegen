import { z } from "zod";

const whenMessage = "must be a date-time with a zone, like 2031-05-03T09:00:00Z";

const shiftFields = {
  title: z
    .string({ error: "title is required" })
    .trim()
    .min(3, "title must be 3 to 80 characters")
    .max(80, "title must be 3 to 80 characters"),
  startsAt: z.iso.datetime({ offset: true, error: `startsAt ${whenMessage}` }),
  endsAt: z.iso.datetime({ offset: true, error: `endsAt ${whenMessage}` }),
  cap: z
    .number({ error: "cap must be a whole number" })
    .int("cap must be a whole number")
    .min(1, "cap must be between 1 and 50")
    .max(50, "cap must be between 1 and 50"),
};

export const shiftCreate = z.object(shiftFields);
export const shiftPatch = z.object(shiftFields).partial();
export type ShiftCreate = z.infer<typeof shiftCreate>;
