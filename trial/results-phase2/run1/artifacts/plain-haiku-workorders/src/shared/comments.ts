import { z } from "zod";

export const commentInput = z.object({
  workOrderId: z.string().min(1, "Work order is required"),
  body: z.string().min(1, "Comment cannot be empty").max(2000, "Comment is at most 2000 characters"),
});

export type CommentInput = z.infer<typeof commentInput>;
