import { z } from "zod";
import { requiredText } from "./text.ts";

const authorId = z.string({ error: "Author is required" }).refine((value) => value.trim().length > 0, {
  error: "Author is required",
});

export const postCreate = z.object({
  authorId,
  title: requiredText("Title is required"),
  body: requiredText("Body is required"),
  published: z.boolean({ error: "Published must be true or false" }).default(false),
});

// Every field optional; a PATCH changes only what it names.
export const postPatch = z.object({
  authorId: authorId.optional(),
  title: requiredText("Title is required").optional(),
  body: requiredText("Body is required").optional(),
  published: z.boolean({ error: "Published must be true or false" }).optional(),
});

export type PostCreate = z.output<typeof postCreate>;
