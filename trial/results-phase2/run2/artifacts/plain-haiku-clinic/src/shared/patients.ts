import { z } from "zod";

export const patientCreate = z.object({
  fullName: z.string().trim().min(1, "is required").max(200, "is at most 200 characters"),
  phone: z.string().trim().min(1, "is required").max(50, "is at most 50 characters"),
  email: z.email("must be a valid email address").nullish(),
  notes: z.string().max(2000, "is at most 2000 characters").nullish(),
});

export const patientPatch = patientCreate.partial();
