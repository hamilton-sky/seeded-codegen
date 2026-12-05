import { z } from "zod";

export const commentBody = z
  .string({ error: "Comment is required" })
  .transform((s) => s.trim())
  .pipe(
    z
      .string()
      .min(1, { error: "Comment is required" })
      .max(2000, { error: "Comment must be at most 2000 characters" }),
  );

export const commentInput = z.object({
  workOrderId: z
    .string({ error: "Work order is required" })
    .min(1, { error: "Work order is required" }),
  body: commentBody,
});
