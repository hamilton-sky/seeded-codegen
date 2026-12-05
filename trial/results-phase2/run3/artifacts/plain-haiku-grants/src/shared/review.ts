import { z } from "zod";

export const reviewInput = z.object({
  proposalId: z.string().min(1, "Application is required"),
  score: z
    .number({ error: "Score must be a number" })
    .int("Score must be a whole number")
    .min(1, "Score must be from 1 to 10")
    .max(10, "Score must be from 1 to 10"),
  comments: z.string().max(5000, "Comments must be at most 5000 characters").nullish(),
});

export const reviewPatch = reviewInput.omit({ proposalId: true }).partial();
