import { z } from "zod";
import { fullName, phone } from "./common.ts";

export const patientCreate = z.object({
  fullName,
  phone,
  email: z.email({ error: "Email must be a valid email address" }).nullable().optional(),
  notes: z
    .string({ error: "Notes must be text" })
    .max(2000, "Notes may be at most 2000 characters")
    .nullable()
    .optional(),
});

export const patientUpdate = patientCreate.partial();

export type PatientInput = z.infer<typeof patientCreate>;
