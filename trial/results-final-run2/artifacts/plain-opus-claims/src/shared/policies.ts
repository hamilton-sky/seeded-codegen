import { z } from "zod";
import { money, requiredText } from "./common.ts";

export const PRODUCTS = ["car", "home", "travel"] as const;
export type Product = (typeof PRODUCTS)[number];

export const policyCreateSchema = z.object({
  number: requiredText,
  holder: requiredText,
  product: z.enum(PRODUCTS, { error: "Choose car, home or travel" }),
  coverageLimit: money.positive("Must be more than 0"),
});

export const policyPatchSchema = policyCreateSchema.partial();

export type PolicyInput = z.infer<typeof policyCreateSchema>;

export type Policy = {
  id: string;
  number: string;
  holder: string;
  product: Product;
  coverageLimit: number;
  claimCount: number;
};
