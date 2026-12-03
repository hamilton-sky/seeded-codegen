import { z } from "zod";
import { money, requiredText } from "./common.ts";

export const claimItemCreateSchema = z.object({
  claimId: requiredText("Claim", 100),
  description: requiredText("Description", 1000),
  quantity: z
    .number({ error: "Quantity must be a number" })
    .int({ error: "Quantity must be a whole number" })
    .min(1, { error: "Quantity must be at least 1" }),
  unitPrice: money("Unit price"),
});

/** The claim an item belongs to is fixed once the item exists. */
export const claimItemUpdateSchema = claimItemCreateSchema.omit({ claimId: true }).partial();

export type ClaimItemInput = z.infer<typeof claimItemCreateSchema>;

export type ClaimItem = ClaimItemInput & { id: string; amount: number; addedBy: string };

export function itemAmount(quantity: number, unitPrice: number): number {
  return Math.round(quantity * unitPrice * 100) / 100;
}
