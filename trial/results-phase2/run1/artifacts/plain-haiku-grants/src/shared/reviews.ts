import { z } from "zod";

const SCORE_MESSAGE = { error: "must be a whole number from 1 to 10" };

export const reviewCreate = z.object({
  proposalId: z.string({ error: "is required" }).min(1, { error: "is required" }),
  score: z
    .number({ error: "must be a whole number from 1 to 10" })
    .int(SCORE_MESSAGE)
    .min(1, SCORE_MESSAGE)
    .max(10, SCORE_MESSAGE),
  comments: z
    .string({ error: "must be text" })
    .max(5000, { error: "must be at most 5000 characters" })
    .optional(),
});

export const reviewUpdate = reviewCreate.omit({ proposalId: true }).partial();
