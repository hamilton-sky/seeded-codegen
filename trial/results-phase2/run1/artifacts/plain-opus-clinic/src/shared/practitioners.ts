import { z } from "zod";
import { fullName, phone } from "./common.ts";

export const SPECIALTIES = ["physio", "dental", "general"] as const;
export type Specialty = (typeof SPECIALTIES)[number];

export const practitionerCreate = z.object({
  fullName,
  specialty: z.enum(SPECIALTIES, { error: "Specialty must be physio, dental or general" }),
  phone,
});

export const practitionerUpdate = practitionerCreate.partial();

export type PractitionerInput = z.infer<typeof practitionerCreate>;
