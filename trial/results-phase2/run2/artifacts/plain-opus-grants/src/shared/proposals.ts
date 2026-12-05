import { z } from "zod";

export const proposalStatuses = ["draft", "submitted", "in-review", "funded", "declined", "withdrawn"] as const;
export type ProposalStatus = (typeof proposalStatuses)[number];

const titleMsg = "Title must be 5 to 150 characters";
const summaryMsg = "Summary must be 200 to 20,000 characters";
const amountMsg = "Amount requested must be from 1,000 to 250,000 euros";

export const proposalCreate = z.object({
  organisationId: z.string({ error: "Organisation is required" }).min(1, "Organisation is required"),
  title: z.string({ error: "Title is required" }).trim().min(5, titleMsg).max(150, titleMsg),
  summary: z.string({ error: "Summary is required" }).min(200, summaryMsg).max(20000, summaryMsg),
  amountRequested: z
    .number({ error: "Amount requested must be a number" })
    .min(1000, amountMsg)
    .max(250000, amountMsg)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Amount requested must be in whole cents"),
});

export const proposalUpdate = proposalCreate.partial();
