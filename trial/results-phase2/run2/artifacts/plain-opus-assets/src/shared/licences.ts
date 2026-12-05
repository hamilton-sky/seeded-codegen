import { z } from "zod";
import { isoDate, text } from "./common.ts";

const fields = {
  product: text(2, 80),
  vendorUrl: z
    .string({ error: "must be text" })
    .max(2000)
    .refine(
      (v) => {
        if (!/^https?:\/\/\S+$/i.test(v)) return false;
        try {
          const u = new URL(v);
          return u.protocol === "http:" || u.protocol === "https:";
        } catch {
          return false;
        }
      },
      { message: "must start with http:// or https://" },
    )
    .nullable()
    .optional(),
  seats: z
    .number({ error: "must be a whole number" })
    .int({ message: "must be a whole number" })
    .min(1, { message: "must be at least 1" })
    .max(10000, { message: "must be at most 10000" }),
  expiresOn: isoDate.nullable().optional(),
};

export const licenceCreate = z.object(fields);
export const licencePatch = z.object(fields).partial();

export type LicenceInput = z.infer<typeof licenceCreate>;

export type Licence = {
  id: string;
  product: string;
  vendorUrl: string | null;
  seats: number;
  expiresOn: string | null;
  seatsUsed: number;
};
