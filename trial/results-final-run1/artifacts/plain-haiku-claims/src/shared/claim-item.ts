import { z } from "zod";
import { money } from "./common.ts";

export const itemInput = z.object({
  claimId: z.string().min(1, "is required"),
  description: z.string().trim().min(1, "is required"),
  quantity: z.number().int("must be a whole number").positive("must be more than zero"),
  unitPrice: money,
});

export const itemPatch = itemInput.omit({ claimId: true }).partial();
