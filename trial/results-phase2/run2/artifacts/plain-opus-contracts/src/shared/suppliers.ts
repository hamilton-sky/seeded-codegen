import { z } from "zod";

function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/** Blank optional text counts as "not given". */
const optionalText = (schema: z.ZodString) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : typeof v === "string" ? v.trim() : v),
    schema.nullable().optional(),
  );

export const supplierFields = {
  name: z
    .string({ error: "Name is required" })
    .trim()
    .min(1, { error: "Name is required" })
    .max(200, { error: "Name must be at most 200 characters" }),
  website: optionalText(
    z
      .string({ error: "Website must be text" })
      .max(500, { error: "Website must be at most 500 characters" })
      .refine(isHttpUrl, { error: "Website must be a web address starting with http:// or https://" }),
  ),
  phone: optionalText(
    z
      .string({ error: "Phone must be text" })
      .max(40, { error: "Phone must be at most 40 characters" }),
  ),
};

export const supplierCreateSchema = z.object(supplierFields);
export const supplierUpdateSchema = z.object(supplierFields).partial();

export type SupplierInput = z.infer<typeof supplierCreateSchema>;

export type Supplier = {
  id: string;
  name: string;
  website: string | null;
  phone: string | null;
  contractCount: number;
  activeValue: number;
};
