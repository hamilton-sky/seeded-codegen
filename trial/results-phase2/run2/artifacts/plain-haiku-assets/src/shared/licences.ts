import { z } from "zod";
import { isoDate } from "./common.ts";

export const licenceInput = z.object({
  product: z
    .string()
    .min(2, "must be at least 2 characters")
    .max(80, "must be at most 80 characters"),
  vendorUrl: z
    .string()
    .regex(/^https?:\/\/\S+$/, "must start with http:// or https://")
    .nullable()
    .optional(),
  seats: z
    .number({ error: "must be a whole number" })
    .int("must be a whole number")
    .min(1, "must be at least 1")
    .max(10000, "must be at most 10,000"),
  expiresOn: isoDate.nullable().optional(),
});

export const licencePatch = licenceInput.partial();
