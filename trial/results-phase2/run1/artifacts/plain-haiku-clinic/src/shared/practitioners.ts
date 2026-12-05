import { z } from "zod";

export const SPECIALTIES = ["physio", "dental", "general"] as const;

export const practitionerInput = z.object({
  fullName: z.string().trim().min(1, "Required").max(200, "Too long (max 200)"),
  specialty: z.enum(SPECIALTIES, { error: "Must be physio, dental or general" }),
  phone: z.string().trim().min(1, "Required").max(40, "Too long (max 40)"),
});

export const practitionerPatch = practitionerInput.partial();
