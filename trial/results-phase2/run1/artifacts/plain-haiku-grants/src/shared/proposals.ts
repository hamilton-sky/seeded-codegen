import { z } from "zod";

export const PROPOSAL_STATUSES = [
  "draft",
  "submitted",
  "in-review",
  "funded",
  "declined",
  "withdrawn",
] as const;

export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export const PROPOSAL_MOVES = ["submit", "review", "fund", "decline", "withdraw"] as const;

export type ProposalMove = (typeof PROPOSAL_MOVES)[number];

export const proposalCreate = z.object({
  organisationId: z.string({ error: "is required" }).min(1, { error: "is required" }),
  title: z
    .string({ error: "must be text" })
    .min(5, { error: "must be 5 to 150 characters" })
    .max(150, { error: "must be 5 to 150 characters" }),
  summary: z
    .string({ error: "must be text" })
    .min(200, { error: "must be 200 to 20000 characters" })
    .max(20000, { error: "must be 200 to 20000 characters" }),
  amountRequested: z
    .number({ error: "must be a number of euros" })
    .min(1000, { error: "must be from 1000 to 250000 euros" })
    .max(250000, { error: "must be from 1000 to 250000 euros" })
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, {
      error: "must be a whole number of cents",
    }),
});

export const proposalUpdate = proposalCreate.partial();
