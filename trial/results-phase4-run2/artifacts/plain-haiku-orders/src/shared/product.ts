import { z } from "zod";

export const productCreateSchema = z.object({
  name: z.string().trim().min(1),
  price: z.number().int().min(0),
  stock: z.number().int().min(0).default(0),
});

export const productPatchSchema = z.object({
  name: z.string().trim().min(1).optional(),
  price: z.number().int().min(0).optional(),
  stock: z.number().int().min(0).optional(),
});

export type ProductCreate = z.output<typeof productCreateSchema>;
export type ProductPatch = z.output<typeof productPatchSchema>;
