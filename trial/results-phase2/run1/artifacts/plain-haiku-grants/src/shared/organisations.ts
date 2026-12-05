import { z } from "zod";

const WEB_ADDRESS = /^https?:\/\/\S+$/;

export const organisationCreate = z.object({
  name: z
    .string({ error: "must be text" })
    .trim()
    .min(1, { error: "must not be empty" })
    .max(200, { error: "must be at most 200 characters" }),
  website: z
    .union([
      z.literal(""),
      z.string({ error: "must be text" }).regex(WEB_ADDRESS, {
        error: "must be a web address starting with http:// or https://",
      }),
    ])
    .optional(),
});

export const organisationUpdate = organisationCreate.partial();
