import { z } from "zod";

const notBlank = (s: string) => s.trim() !== "";

export const postInput = z.object({
  authorId: z.string().refine(notBlank, "author is required"),
  title: z.string().trim().min(1, "title is required"),
  body: z.string().refine(notBlank, "body is required"),
  published: z.boolean().default(false),
});

export const postPatch = z.object({
  authorId: z.string().refine(notBlank, "author is required").optional(),
  title: z.string().trim().min(1, "title is required").optional(),
  body: z.string().refine(notBlank, "body is required").optional(),
  published: z.boolean().optional(),
});

export type PostInput = z.infer<typeof postInput>;
export type PostPatch = z.infer<typeof postPatch>;

export type Post = {
  id: string;
  authorId: string;
  title: string;
  body: string;
  published: boolean;
};
