import { z } from "zod";

export const websitePattern = /^https?:\/\/[^\s]+$/i;

export const organisationCreateSchema = z.object({
  name: z
    .string({ error: "Name is required" })
    .trim()
    .min(1, "Name is required")
    .max(200, "Name must be at most 200 characters"),
  website: z
    .string({ error: "Website must be a web address" })
    .trim()
    .max(2000, "Website must be at most 2000 characters")
    .regex(websitePattern, "Website must be a web address starting with http:// or https://")
    .nullable()
    .optional(),
});

export const organisationPatchSchema = organisationCreateSchema.partial();

export interface Organisation {
  id: string;
  name: string;
  website: string | null;
  proposalCount: number;
}
