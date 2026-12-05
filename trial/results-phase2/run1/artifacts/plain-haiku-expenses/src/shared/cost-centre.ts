import { z } from "zod";
import { hasAtMostTwoDecimals } from "./money.ts";

export const costCentreFields = {
  code: z.string({ error: "Code is required" }).regex(/^[A-Z]{2}-\d{3}$/, "Code must look like CC-104"),
  name: z
    .string({ error: "Name is required" })
    .min(1, "Name is required")
    .max(120, "Name can be at most 120 characters"),
  budget: z
    .number({ error: "Budget must be a number of euros" })
    .min(0, "Budget cannot be negative")
    .max(1000000, "Budget can be at most 1000000 euros")
    .refine(hasAtMostTwoDecimals, "Budget can have at most two decimals"),
};

export const costCentreInput = z.object(costCentreFields);
export const costCentrePatch = z.object(costCentreFields).partial();
