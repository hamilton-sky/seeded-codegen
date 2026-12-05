import { z } from "zod";
import { boundedText, emptyToNull, isoDate } from "./common.ts";

export const licenceCreate = z.object({
  product: boundedText("Product", 2, 80),
  vendorUrl: z
    .preprocess(
      emptyToNull,
      z
        .string({ error: "Vendor url must be a web address" })
        .trim()
        .max(2000, "Vendor url is too long")
        .regex(/^https?:\/\/[^\s/]+\S*$/i, "Vendor url must start with http:// or https://")
        .nullable(),
    )
    .optional(),
  seats: z
    .number({ error: "Seats must be a whole number" })
    .int("Seats must be a whole number")
    .min(1, "Seats must be 1 to 10,000")
    .max(10000, "Seats must be 1 to 10,000"),
  expiresOn: z.preprocess(emptyToNull, isoDate("Expires on").nullable()).optional(),
});

export const licenceUpdate = licenceCreate.partial();

export type LicenceInput = z.infer<typeof licenceCreate>;

export type Licence = {
  id: string;
  product: string;
  vendorUrl: string | null;
  seats: number;
  expiresOn: string | null;
  seatsUsed: number;
};
