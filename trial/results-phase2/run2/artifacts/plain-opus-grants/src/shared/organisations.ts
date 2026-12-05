import { z } from "zod";

export const organisationCreate = z.object({
  name: z
    .string({ error: "Name is required" })
    .trim()
    .min(1, "Name is required")
    .max(200, "Name must be at most 200 characters"),
  website: z
    .string({ error: "Website must be a web address" })
    .trim()
    .max(2000, "Website is too long")
    .regex(/^https?:\/\/\S+$/i, "Website must start with http:// or https://")
    .nullable()
    .optional(),
});

export const organisationUpdate = organisationCreate.partial();
