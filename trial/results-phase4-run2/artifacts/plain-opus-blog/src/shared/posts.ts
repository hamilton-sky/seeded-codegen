import { z } from "zod";

const required = (label: string) =>
  z.string({ error: `${label} is required` }).regex(/\S/, { error: `${label} is required` });

const authorId = required("Author");
const title = required("Title");
const body = required("Body");
const published = z.boolean({ error: "Published must be true or false" });

export const postCreateSchema = z.object({
  authorId,
  title,
  body,
  published: published.optional().default(false),
});

export const postUpdateSchema = z.object({
  authorId: authorId.optional(),
  title: title.optional(),
  body: body.optional(),
  published: published.optional(),
});

export type PostCreate = z.infer<typeof postCreateSchema>;
export type PostUpdate = z.infer<typeof postUpdateSchema>;

export type Post = {
  id: string;
  authorId: string;
  title: string;
  body: string;
  published: boolean;
};
