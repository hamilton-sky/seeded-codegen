import { z } from "zod";
import { moneySchema } from "./money.ts";

export const CODE_PATTERN = /^[A-Z]{2}-\d{3}$/;

export const costCentreFields = {
  code: z
    .string({ error: "Code is required" })
    .regex(CODE_PATTERN, { error: "Code must look like CC-104: two capital letters, a dash and three digits" }),
  name: z
    .string({ error: "Name is required" })
    .trim()
    .min(1, { error: "Name is required" })
    .max(120, { error: "Name must be at most 120 characters" }),
  budget: moneySchema("Budget", { min: 0, minExclusive: false, max: 1_000_000 }),
};

export const costCentreCreateSchema = z.object(costCentreFields);
export const costCentreUpdateSchema = z.object(costCentreFields).partial();

export type CostCentreInput = z.infer<typeof costCentreCreateSchema>;

export interface CostCentre {
  id: string;
  code: string;
  name: string;
  budget: number;
  approvedTotal: number;
}
