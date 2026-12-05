import { z } from "zod";

export const reviewerCreate = z.object({
  userName: z
    .string({ error: "must be text" })
    .trim()
    .min(1, { error: "must not be empty" })
    .max(100, { error: "must be at most 100 characters" }),
  fullName: z
    .string({ error: "must be text" })
    .trim()
    .min(1, { error: "must not be empty" })
    .max(200, { error: "must be at most 200 characters" }),
  organisationId: z.string({ error: "is required" }).min(1, { error: "is required" }),
});

export const reviewerUpdate = reviewerCreate.partial();
