import { z } from "zod";

export const websiteField = z
  .string()
  .regex(/^https?:\/\/\S+$/i, "Website must start with http:// or https://");

export const organisationInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(200, "Name must be at most 200 characters"),
  website: z.union([websiteField, z.literal("")]).nullish(),
});
