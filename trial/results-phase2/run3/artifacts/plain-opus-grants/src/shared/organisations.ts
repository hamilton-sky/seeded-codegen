import { z } from "zod";

export const organisationCreate = z.object({
  name: z
    .string({ error: "Name is required" })
    .trim()
    .min(1, "Name is required")
    .max(200, "Name must be at most 200 characters"),
  website: z
    .string({ error: "Website must be text" })
    .trim()
    .max(500, "Website must be at most 500 characters")
    .regex(/^https?:\/\/\S+$/i, "Website must be a web address starting with http:// or https://")
    .nullish(),
});

export const organisationUpdate = organisationCreate.partial();

export type OrganisationInput = z.infer<typeof organisationCreate>;

export interface Organisation {
  id: string;
  name: string;
  website: string | null;
  proposalCount: number;
}
