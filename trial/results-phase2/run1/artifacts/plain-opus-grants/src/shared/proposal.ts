import { z } from "zod";

export const proposalStatuses = ["draft", "submitted", "in-review", "funded", "declined", "withdrawn"] as const;
export type ProposalStatus = (typeof proposalStatuses)[number];

export const proposalMoves = ["submit", "review", "fund", "decline", "withdraw"] as const;
export type ProposalMove = (typeof proposalMoves)[number];

export const REVIEWS_NEEDED = 3;
export const FUNDING_THRESHOLD = 7;

export function isWholeCents(n: number): boolean {
  return Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
}

const amountMessage = "Amount requested must be from 1,000 to 250,000 euros";
const titleMessage = "Title must be 5 to 150 characters";
const summaryMessage = "Summary must be between 200 and 20,000 characters";

export const proposalCreateSchema = z.object({
  organisationId: z.string({ error: "Organisation is required" }).min(1, "Organisation is required"),
  title: z.string({ error: "Title is required" }).trim().min(5, titleMessage).max(150, titleMessage),
  summary: z.string({ error: "Summary is required" }).min(200, summaryMessage).max(20000, summaryMessage),
  amountRequested: z
    .number({ error: "Amount requested must be a number" })
    .min(1000, amountMessage)
    .max(250000, amountMessage)
    .refine(isWholeCents, "Amount requested must be in whole cents"),
});

export const proposalPatchSchema = proposalCreateSchema.partial();

export interface Proposal {
  id: string;
  organisationId: string;
  title: string;
  summary: string;
  amountRequested: number;
  status: ProposalStatus;
  applicantId: string;
  reviewCount: number;
  averageScore: number | null;
}
