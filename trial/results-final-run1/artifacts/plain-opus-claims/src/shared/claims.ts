import { z } from "zod";
import { isoDate, oneOf, requiredText } from "./common.ts";

export const CAUSES = ["accident", "theft", "weather", "other"] as const;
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
  policyId: requiredText("Policy", 100),
  summary: requiredText("Summary", 1000),
  cause: oneOf("Cause", CAUSES),
  incidentDate: isoDate("Incident date"),
  fileBy: isoDate("File by").nullish(),
});

export const claimUpdateSchema = claimCreateSchema.partial();

export type ClaimInput = z.infer<typeof claimCreateSchema>;

export type Claim = {
  id: string;
  policyId: string;
  summary: string;
  cause: (typeof CAUSES)[number];
  incidentDate: string;
  fileBy: string | null;
  status: ClaimStatus;
  claimantId: string;
  itemCount: number;
  claimedTotal: number;
  assessmentCount: number;
};

export const claimListQuerySchema = z.object({
  status: z.string().optional(),
  cause: z.string().optional(),
  policyId: z.string().optional(),
  limit: z.coerce
    .number({ error: "limit must be a number" })
    .int({ error: "limit must be a whole number" })
    .min(1, { error: "limit must be at least 1" })
    .max(1000, { error: "limit must be at most 1000" })
    .default(10),
  offset: z.coerce
    .number({ error: "offset must be a number" })
    .int({ error: "offset must be a whole number" })
    .min(0, { error: "offset must not be negative" })
    .default(0),
});
