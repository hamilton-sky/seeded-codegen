import { z } from "zod";

// Forms send "" for an empty optional text field; treat that as absent.
const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const supplierInput = z.object({
  name: z.string().trim().min(1, "is required").max(200),
  website: z.preprocess(blankToUndefined, z.url({ protocol: /^https?$/ }).max(500).optional()),
  phone: z.preprocess(blankToUndefined, z.string().trim().max(40).optional()),
});

export type SupplierInput = z.infer<typeof supplierInput>;
