import { z } from "zod";
import { optionalEmail, optionalText, phoneField, requiredText } from "./common.ts";

export const patientCreateSchema = z.object({
  fullName: requiredText("Full name", 200),
  phone: phoneField(),
  email: optionalEmail(),
  notes: optionalText("Notes", 2000),
});

export const patientUpdateSchema = patientCreateSchema.partial();

export type PatientInput = z.infer<typeof patientCreateSchema>;

export interface Patient {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  notes: string | null;
}
