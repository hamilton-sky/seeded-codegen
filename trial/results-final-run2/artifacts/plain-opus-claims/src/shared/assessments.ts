import { z } from "zod";
import { money, reference } from "./common.ts";

export const RECOMMENDATIONS = ["pay", "decline", "partial"] as const;
export type Recommendation = (typeof RECOMMENDATIONS)[number];

export const assessmentCreateSchema = z.object({
  claimId: reference("claim"),
  recommendation: z.enum(RECOMMENDATIONS, { error: "Choose pay, decline or partial" }),
  amount: money.nonnegative("Must not be negative"),
  note: z.string({ error: "Must be text" }).trim().nullish(),
});

export type AssessmentInput = z.infer<typeof assessmentCreateSchema>;

export type Assessment = {
  id: string;
  claimId: string;
  recommendation: Recommendation;
  amount: number;
  note: string | null;
  adjusterId: string;
};
