import { z } from "zod";
import { requiredText } from "./validation.ts";

export function isWebAddress(value: string): boolean {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.length > 0;
  } catch {
    return false;
  }
}

const supplierFields = {
  name: requiredText("Name")
    .trim()
    .min(1, "Name is required")
    .max(200, "Name must be at most 200 characters"),
  website: z
    .string({ error: "Website must be text" })
    .trim()
    .max(2000, "Website is too long")
    .refine(isWebAddress, "Website must be a web address starting with http:// or https://")
    .nullable()
    .optional(),
  phone: z
    .string({ error: "Phone must be text" })
    .trim()
    .max(50, "Phone must be at most 50 characters")
    .nullable()
    .optional(),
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
