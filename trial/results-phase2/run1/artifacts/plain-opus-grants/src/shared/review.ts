import { z } from "zod";

const scoreMessage = "Score must be a whole number from 1 to 10";

export const reviewCreateSchema = z.object({
  proposalId: z.string({ error: "Proposal is required" }).min(1, "Proposal is required"),
  score: z
    .number({ error: scoreMessage })
    .int(scoreMessage)
    .min(1, scoreMessage)
    .max(10, scoreMessage),
  comments: z
    .string({ error: "Comments must be text" })
    .max(5000, "Comments must be at most 5000 characters")
    .nullable()
    .optional(),
});

export const reviewPatchSchema = reviewCreateSchema.omit({ proposalId: true }).partial();

export interface Review {
  id: string;
  proposalId: string;
  score: number;
  comments: string | null;
  reviewerId: string;
}
