import { z } from "zod";

export const SPECIALTIES = ["physio", "dental", "general"] as const;
export type Specialty = (typeof SPECIALTIES)[number];

const fullName = z.string().trim().min(1, "Full name is required").max(200, "Full name is at most 200 characters");
const phone = z.string().trim().min(1, "Phone is required").max(40, "Phone is at most 40 characters");
const specialty = z.enum(SPECIALTIES, { error: "Specialty must be one of physio, dental, general" });

export const practitionerCreateSchema = z.object({ fullName, specialty, phone });
export const practitionerUpdateSchema = z.object({
  fullName: fullName.optional(),
  specialty: specialty.optional(),
  phone: phone.optional(),
});

export type PractitionerInput = z.infer<typeof practitionerCreateSchema>;
export type PractitionerPatch = z.infer<typeof practitionerUpdateSchema>;

export interface Practitioner {
  id: string;
  fullName: string;
  specialty: Specialty;
  phone: string;
}
