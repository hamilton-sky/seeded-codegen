import { z } from "zod";

export const SIGNUP_STATUSES = ["confirmed", "cancelled"] as const;
export type SignupStatus = (typeof SIGNUP_STATUSES)[number];

export const signupCreate = z.object({
  shiftId: z.string().min(1),
  volunteerId: z.string().min(1),
});

export type Signup = {
  id: string;
  shiftId: string;
  volunteerId: string;
  status: SignupStatus;
  signedUpBy: string;
};
