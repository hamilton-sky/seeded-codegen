import { z } from "zod";

export const authorCreateSchema = z.object({
  name: z.string({ error: "Name is required" }).regex(/\S/, { error: "Name is required" }),
});

export type AuthorCreate = z.infer<typeof authorCreateSchema>;

export type Author = {
  id: string;
  name: string;
};
