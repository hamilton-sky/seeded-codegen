import { z } from "zod";

const score = z
  .number({ error: "Score must be a number" })
  .int("Score must be a whole number")
  .min(1, "Score must be at least 1")
  .max(10, "Score must be at most 10");

const comments = z
  .string({ error: "Comments must be text" })
  .max(5000, "Comments must be at most 5000 characters")
  .nullish();

export const reviewCreate = z.object({
  proposalId: z.string({ error: "Proposal is required" }).trim().min(1, "Proposal is required"),
  score,
  comments,
});

export const reviewUpdate = z.object({ score: score.optional(), comments });

export interface Review {
  id: string;
  proposalId: string;
  score: number;
  comments: string | null;
  reviewerId: string;
}
