import { z } from "zod";

export const authorInput = z.object({
  name: z.string().trim().min(1, "name is required"),
});

export type AuthorInput = z.infer<typeof authorInput>;

export type Author = {
  id: string;
  name: string;
};
