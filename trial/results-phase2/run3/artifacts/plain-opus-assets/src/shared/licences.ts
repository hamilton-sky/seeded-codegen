import { z } from "zod";
import { dateString } from "./common.ts";

const product = z
  .string({ error: "is required" })
  .trim()
  .min(2, "must be 2 to 80 characters")
  .max(80, "must be 2 to 80 characters");
const vendorUrl = z
  .string({ error: "must be a web address" })
  .max(2000, "is too long")
  .refine((v) => {
    if (!/^https?:\/\//i.test(v)) return false;
    try {
      new URL(v);
      return true;
    } catch {
      return false;
    }
  }, "must start with http:// or https://")
  .nullable();
const seats = z
  .number({ error: "must be a whole number" })
  .int("must be a whole number")
  .min(1, "must be 1 to 10000")
  .max(10000, "must be 1 to 10000");
const expiresOn = dateString.nullable();

export const licenceCreateSchema = z.object({
  product,
  vendorUrl: vendorUrl.optional(),
  seats,
  expiresOn: expiresOn.optional(),
});
export const licenceUpdateSchema = z.object({
  product: product.optional(),
  vendorUrl: vendorUrl.optional(),
  seats: seats.optional(),
  expiresOn: expiresOn.optional(),
});

export type Licence = {
  id: string;
  product: string;
  vendorUrl: string | null;
  seats: number;
  expiresOn: string | null;
  seatsUsed: number;
};
