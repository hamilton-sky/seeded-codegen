import { z } from "zod";

export const commentCreateSchema = z.object({
  workOrderId: z.string({ error: "Work order is required" }).min(1, { error: "Work order is required" }),
  body: z
    .string({ error: "Body is required" })
    .trim()
    .min(1, { error: "Body is required" })
    .max(2000, { error: "Body must be at most 2000 characters" }),
});

export type CommentCreate = z.infer<typeof commentCreateSchema>;

export interface Comment {
  id: string;
  workOrderId: string;
  body: string;
  authorId: string;
  createdAt: string;
}
