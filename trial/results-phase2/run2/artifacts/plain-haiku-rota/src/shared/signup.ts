import { z } from "zod";

export const signupCreate = z.object({
  shiftId: z.string({ error: "shiftId is required" }).min(1, "shiftId is required"),
  volunteerId: z.string({ error: "volunteerId is required" }).min(1, "volunteerId is required"),
});
export type SignupCreate = z.infer<typeof signupCreate>;
