import { z } from "zod";
import { isWholeCents } from "./money.ts";

export const COST_CENTRE_CODE = /^[A-Z]{2}-\d{3}$/;

export const costCentreCreateSchema = z.object({
  code: z
    .string({ error: "Code is required" })
    .regex(COST_CENTRE_CODE, "Code must look like CC-104: two capital letters, a dash and three digits"),
  name: z
    .string({ error: "Name is required" })
    .trim()
    .min(1, "Name is required")
    .max(120, "Name must be at most 120 characters"),
  budget: z
    .number({ error: "Budget must be a number of euros" })
    .min(0, "Budget must be zero or more")
    .max(1_000_000, "Budget must be at most 1,000,000")
    .refine(isWholeCents, "Budget must be in whole cents (at most two decimals)"),
});

export const costCentreUpdateSchema = costCentreCreateSchema.partial();

export type CostCentreInput = z.infer<typeof costCentreCreateSchema>;

export type CostCentre = {
  id: string;
  code: string;
  name: string;
  budget: number;
  approvedTotal: number;
};
