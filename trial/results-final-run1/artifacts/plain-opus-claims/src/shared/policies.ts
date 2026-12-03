import { z } from "zod";
import { money, oneOf, requiredText } from "./common.ts";

export const PRODUCTS = ["car", "home", "travel"] as const;
export type Product = (typeof PRODUCTS)[number];

export const policyCreateSchema = z.object({
  number: requiredText("Number", 100),
  holder: requiredText("Holder", 200),
  product: oneOf("Product", PRODUCTS),
  coverageLimit: money("Coverage limit").refine((n) => n > 0, { error: "Coverage limit must be greater than 0" }),
});

export const policyUpdateSchema = policyCreateSchema.partial();

export type PolicyInput = z.infer<typeof policyCreateSchema>;

export type Policy = PolicyInput & { id: string; claimCount: number };
