import { z } from "zod";
import { hasWholeCents } from "./common.ts";

export const COST_CENTRE_CODE = /^[A-Z]{2}-\d{3}$/;
export const MAX_BUDGET = 1_000_000;

export const costCentreCreateSchema = z.object({
  code: z
    .string({ error: "Code is required" })
    .regex(COST_CENTRE_CODE, "Code must be two capital letters, a dash and three digits, like CC-104"),
  name: z
    .string({ error: "Name is required" })
    .trim()
    .min(1, "Name is required")
    .max(120, "Name must be at most 120 characters"),
  budget: z
    .number({ error: (iss) => (iss.input === undefined ? "Budget is required" : "Budget must be a number") })
    .min(0, "Budget must be between 0 and 1000000")
    .max(MAX_BUDGET, "Budget must be between 0 and 1000000")
    .refine(hasWholeCents, "Budget must be in whole cents (at most two decimals)"),
});

export const costCentreUpdateSchema = costCentreCreateSchema.partial();

export type CostCentreInput = z.infer<typeof costCentreCreateSchema>;
export type CostCentreUpdate = z.infer<typeof costCentreUpdateSchema>;

export interface CostCentre {
  id: string;
  code: string;
  name: string;
  budget: number;
  approvedTotal: number;
}
