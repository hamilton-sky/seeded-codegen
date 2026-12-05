import { z } from "zod";

export const signupStatuses = ["confirmed", "cancelled"] as const;

export const signupInput = z.object({
  shiftId: z.string().min(1),
  volunteerId: z.string().min(1),
});
