import { z } from "zod";

const fullName = z.string().trim().min(1, "Full name is required").max(200, "Full name is at most 200 characters");
const phone = z.string().trim().min(1, "Phone is required").max(40, "Phone is at most 40 characters");
const email = z.email("Email must be a valid email address").max(254).nullable().optional();
const notes = z.string().max(2000, "Notes are at most 2000 characters").nullable().optional();

export const patientCreateSchema = z.object({ fullName, phone, email, notes });
export const patientUpdateSchema = z.object({
  fullName: fullName.optional(),
  phone: phone.optional(),
  email,
  notes,
});

export type PatientInput = z.infer<typeof patientCreateSchema>;
export type PatientPatch = z.infer<typeof patientUpdateSchema>;

export interface Patient {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  notes: string | null;
}
