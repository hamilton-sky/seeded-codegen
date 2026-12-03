import { z } from "zod";
import { isoDate, reference, requiredText } from "./common.ts";

export const CAUSES = ["accident", "theft", "weather", "other"] as const;
export type Cause = (typeof CAUSES)[number];

export const CLAIM_STATUSES = [
  "draft",
  "submitted",
  "in-review",
  "approved",
  "denied",
  "paid",
  "withdrawn",
  "lapsed",
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const CLAIM_MOVES = ["submit", "withdraw", "review", "approve", "deny", "appeal", "pay", "lapse"] as const;
export type ClaimMove = (typeof CLAIM_MOVES)[number];

export const claimCreateSchema = z.object({
  policyId: reference("policy"),
  summary: requiredText,
  cause: z.enum(CAUSES, { error: "Choose accident, theft, weather or other" }),
  incidentDate: isoDate,
  fileBy: isoDate.nullish(),
});

/** The policy a claim is against is fixed once the claim is opened. */
export const claimPatchSchema = claimCreateSchema.omit({ policyId: true }).partial();

export type ClaimInput = z.infer<typeof claimCreateSchema>;

export type Claim = {
  id: string;
  policyId: string;
  summary: string;
  cause: Cause;
  incidentDate: string;
  fileBy: string | null;
  status: ClaimStatus;
  claimantId: string;
  itemCount: number;
  claimedTotal: number;
  assessmentCount: number;
};
