import { z } from "zod";

export const postCreateSchema = z.object({
  authorId: z.string({ error: "Author is required" }).min(1, "Author is required"),
  title: z.string({ error: "Title is required" }).trim().min(1, "Title is required"),
  body: z.string({ error: "Body is required" }).trim().min(1, "Body is required"),
  published: z.boolean({ error: "Published must be true or false" }).optional(),
});

export const postUpdateSchema = z
  .object({
    authorId: z.string({ error: "Author must be text" }).min(1, "Author is required"),
    title: z.string({ error: "Title must be text" }).trim().min(1, "Title is required"),
    body: z.string({ error: "Body must be text" }).trim().min(1, "Body is required"),
    published: z.boolean({ error: "Published must be true or false" }),
  })
  .partial();

export type PostInput = z.infer<typeof postCreateSchema>;
export type PostUpdate = z.infer<typeof postUpdateSchema>;

export type Post = {
  id: string;
  authorId: string;
  title: string;
  body: string;
  published: boolean;
};
