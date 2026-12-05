import { z } from "zod";

export const PROPOSAL_STATUSES = ["draft", "submitted", "in-review", "funded", "declined", "withdrawn"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];
export const PROPOSAL_MOVES = ["submit", "review", "fund", "decline", "withdraw"] as const;
export type ProposalMove = (typeof PROPOSAL_MOVES)[number];

export const REQUIRED_REVIEWS = 3;
export const FUNDING_THRESHOLD = 7;

export const amountRequestedSchema = z
  .number({ error: "Amount requested must be a number" })
  .refine((v) => Number.isFinite(v), "Amount requested must be a number")
  .refine((v) => v >= 1000, "Amount requested must be at least 1000")
  .refine((v) => v <= 250000, "Amount requested must be at most 250000")
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, "Amount requested must be in whole cents");

export const proposalCreate = z.object({
  organisationId: z.string({ error: "Organisation is required" }).trim().min(1, "Organisation is required"),
  title: z
    .string({ error: "Title is required" })
    .trim()
    .min(5, "Title must be at least 5 characters")
    .max(150, "Title must be at most 150 characters"),
  summary: z
    .string({ error: "Summary is required" })
    .min(200, "Summary must be at least 200 characters")
    .max(20000, "Summary must be at most 20000 characters"),
  amountRequested: amountRequestedSchema,
});

export const proposalUpdate = proposalCreate.partial();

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

export interface Page<T> {
  items: T[];
  total: number;
}
