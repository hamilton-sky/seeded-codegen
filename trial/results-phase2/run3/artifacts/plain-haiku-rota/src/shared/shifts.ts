import { z } from "zod";
import { zonedDateTime } from "./time.ts";

export const shiftStatuses = ["open", "cancelled"] as const;

export const shiftInput = z.object({
  title: z.string().min(3).max(80),
  startsAt: zonedDateTime,
  endsAt: zonedDateTime,
  cap: z.number().int().min(1).max(50),
});
