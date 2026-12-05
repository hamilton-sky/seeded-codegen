import { z } from "zod";

export const commentCreateSchema = z.object({
  workOrderId: z.string({ error: "Work order is required" }).min(1, "Work order is required"),
  body: z
    .string({ error: "Body is required" })
    .min(1, "Body is required")
    .max(2000, "Body must be at most 2000 characters")
    .refine((s) => s.trim().length > 0, "Body is required"),
});

export type CommentCreate = z.infer<typeof commentCreateSchema>;

export type Comment = {
  id: string;
  workOrderId: string;
  body: string;
  authorId: string;
  createdAt: string;
};
