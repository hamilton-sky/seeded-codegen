import { z } from "zod";
import { money, oneOf, requiredText } from "./common.ts";

export const RECOMMENDATIONS = ["pay", "decline", "partial"] as const;

export const assessmentCreateSchema = z.object({
  claimId: requiredText("Claim", 100),
  recommendation: oneOf("Recommendation", RECOMMENDATIONS),
  amount: money("Amount"),
  note: z.string({ error: "Note must be text" }).max(2000, { error: "Note must be at most 2000 characters" }).nullish(),
});

export type AssessmentInput = z.infer<typeof assessmentCreateSchema>;

export type Assessment = {
  id: string;
  claimId: string;
  recommendation: (typeof RECOMMENDATIONS)[number];
  amount: number;
  note: string | null;
  adjusterId: string;
};
