import { z } from "zod";
import { money, products } from "./common.ts";

export const policyInput = z.object({
  number: z.string().trim().min(1, "is required"),
  holder: z.string().trim().min(1, "is required"),
  product: z.enum(products),
  coverageLimit: money,
});

export const policyPatch = policyInput.partial();
