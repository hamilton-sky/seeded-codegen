import { z } from "zod";

export const SIGNUP_STATUSES = ["confirmed", "cancelled"] as const;
export type SignupStatus = (typeof SIGNUP_STATUSES)[number];

export const signupCreateSchema = z.object({
  shiftId: z
    .string({ error: "Shift is required" })
    .trim()
    .min(1, { error: "Shift is required" }),
  volunteerId: z
    .string({ error: "Volunteer is required" })
    .trim()
    .min(1, { error: "Volunteer is required" }),
});

export type SignupCreate = z.infer<typeof signupCreateSchema>;

export type Signup = {
  id: string;
  shiftId: string;
  volunteerId: string;
  status: SignupStatus;
  signedUpBy: string;
  createdAt: string;
};
