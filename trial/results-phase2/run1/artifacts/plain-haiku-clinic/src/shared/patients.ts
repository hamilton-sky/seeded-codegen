import { z } from "zod";

export const patientInput = z.object({
  fullName: z.string().trim().min(1, "Required").max(200, "Too long (max 200)"),
  phone: z.string().trim().min(1, "Required").max(40, "Too long (max 40)"),
  email: z.email("Not an email address").nullish(),
  notes: z.string().max(2000, "Too long (max 2000 characters)").nullish(),
});

export const patientPatch = patientInput.partial();
