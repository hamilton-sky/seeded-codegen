import { z } from "zod";
import { isoDate } from "./rules.ts";

export const licenceCreate = z.object({
  product: z.string().trim().min(2, "product must be 2 to 80 characters").max(80, "product must be 2 to 80 characters"),
  vendorUrl: z
    .string()
    .trim()
    .regex(/^https?:\/\/\S+$/, "vendorUrl must start with http:// or https://")
    .nullable()
    .optional(),
  seats: z.number().int("seats must be a whole number").min(1, "seats must be 1 to 10000").max(10000, "seats must be 1 to 10000"),
  expiresOn: isoDate.nullable().optional(),
});

export const licenceUpdate = licenceCreate.partial();
