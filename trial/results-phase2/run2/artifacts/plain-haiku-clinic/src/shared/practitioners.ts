import { z } from "zod";

export const specialties = ["physio", "dental", "general"] as const;
export type Specialty = (typeof specialties)[number];

export const practitionerCreate = z.object({
  fullName: z.string().trim().min(1, "is required").max(200, "is at most 200 characters"),
  specialty: z.enum(specialties),
  phone: z.string().trim().min(1, "is required").max(50, "is at most 50 characters"),
});

export const practitionerPatch = practitionerCreate.partial();
