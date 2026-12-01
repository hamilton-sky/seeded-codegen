import { z } from "zod";

export const authorCreateSchema = z.object({
  name: z.string({ error: "Name is required" }).trim().min(1, "Name is required"),
});

export type AuthorInput = z.infer<typeof authorCreateSchema>;

export type Author = {
  id: string;
  name: string;
};
