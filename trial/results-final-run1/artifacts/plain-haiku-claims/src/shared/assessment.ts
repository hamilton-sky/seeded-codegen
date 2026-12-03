import { z } from "zod";
import { money, recommendations } from "./common.ts";

export const assessmentInput = z.object({
  claimId: z.string().min(1, "is required"),
  recommendation: z.enum(recommendations),
  amount: money,
  note: z.string().nullable().optional(),
});
