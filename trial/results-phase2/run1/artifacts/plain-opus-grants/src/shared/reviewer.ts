import { z } from "zod";

export const reviewerCreateSchema = z.object({
  userName: z
    .string({ error: "User name is required" })
    .trim()
    .min(1, "User name is required")
    .max(100, "User name must be at most 100 characters"),
  fullName: z
    .string({ error: "Full name is required" })
    .trim()
    .min(1, "Full name is required")
    .max(200, "Full name must be at most 200 characters"),
  organisationId: z.string({ error: "Organisation is required" }).min(1, "Organisation is required"),
});

export const reviewerPatchSchema = reviewerCreateSchema.partial();

export interface Reviewer {
  id: string;
  userName: string;
  fullName: string;
  organisationId: string;
}
