import { z } from "zod";

export function isHttpUrl(s: string): boolean {
  if (!/^https?:\/\//i.test(s)) return false;
  try {
    return new URL(s).hostname.length > 0;
  } catch {
    return false;
  }
}

export const supplierFormSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200, "Name must be at most 200 characters"),
  website: z
    .string()
    .trim()
    .max(300, "Website must be at most 300 characters")
    .nullish()
    .refine((v) => !v || isHttpUrl(v), "Website must start with http:// or https://"),
  phone: z.string().trim().max(40, "Phone must be at most 40 characters").nullish(),
});

export const supplierPatchSchema = supplierFormSchema.partial();

export type SupplierInput = z.infer<typeof supplierFormSchema>;
