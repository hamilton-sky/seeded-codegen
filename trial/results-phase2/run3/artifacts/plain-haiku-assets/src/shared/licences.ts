import { z } from "zod";
import { isoDate } from "./dates.ts";

export const licenceInput = z.object({
  product: z.string().min(2).max(80),
  vendorUrl: z
    .string()
    .max(2000)
    .regex(/^https?:\/\/\S+$/i, "must be a web page starting with http:// or https://")
    .nullable()
    .optional(),
  seats: z.number().int().min(1).max(10000),
  expiresOn: isoDate.nullable().optional(),
});

export const licencePatch = licenceInput.partial();
