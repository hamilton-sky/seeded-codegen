import { z } from "zod";
import { causes, isoDate } from "./common.ts";

export const claimInput = z.object({
  policyId: z.string().min(1, "is required"),
  summary: z.string().trim().min(1, "is required"),
  cause: z.enum(causes),
  incidentDate: isoDate,
  fileBy: isoDate.nullable().optional(),
});

export const claimPatch = claimInput.partial();
