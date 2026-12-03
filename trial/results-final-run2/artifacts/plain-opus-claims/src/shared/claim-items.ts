import { z } from "zod";
import { money, reference, requiredText } from "./common.ts";

export const claimItemCreateSchema = z.object({
  claimId: reference("claim"),
  description: requiredText,
  quantity: z
    .number({ error: "Must be a whole number" })
    .int("Must be a whole number")
    .positive("Must be at least 1"),
  unitPrice: money.nonnegative("Must not be negative"),
});

/** An item stays on the claim it was added to. */
export const claimItemPatchSchema = claimItemCreateSchema.omit({ claimId: true }).partial();

export type ClaimItemInput = z.infer<typeof claimItemCreateSchema>;

export type ClaimItem = {
  id: string;
  claimId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  addedBy: string;
};
