import { z } from "zod";

const scoreMsg = "Score must be a whole number from 1 to 10";

export const reviewCreate = z.object({
  proposalId: z.string({ error: "Proposal is required" }).min(1, "Proposal is required"),
  score: z.number({ error: scoreMsg }).int(scoreMsg).min(1, scoreMsg).max(10, scoreMsg),
  comments: z
    .string({ error: "Comments must be text" })
    .max(5000, "Comments must be at most 5000 characters")
    .nullable()
    .optional(),
});

export const reviewUpdate = reviewCreate.omit({ proposalId: true }).partial();
