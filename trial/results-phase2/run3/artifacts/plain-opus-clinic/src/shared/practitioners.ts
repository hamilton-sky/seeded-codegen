import { z } from "zod";
import { phoneField, requiredText } from "./common.ts";

export const SPECIALTIES = ["physio", "dental", "general"] as const;
export type Specialty = (typeof SPECIALTIES)[number];

export const practitionerCreateSchema = z.object({
  fullName: requiredText("Full name", 200),
  specialty: z.enum(SPECIALTIES, {
    error: "Specialty must be one of physio, dental, general",
  }),
  phone: phoneField(),
});

export const practitionerUpdateSchema = practitionerCreateSchema.partial();

export type PractitionerInput = z.infer<typeof practitionerCreateSchema>;

export interface Practitioner {
  id: string;
  fullName: string;
  specialty: Specialty;
  phone: string;
}
