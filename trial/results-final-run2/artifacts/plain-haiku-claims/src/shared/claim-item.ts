import { z } from 'zod';

export const ClaimItemInput = z.object({
  claimId: z.string().min(1, 'Claim is required'),
  description: z.string().trim().min(1, 'Description is required'),
  quantity: z.number().int('Quantity must be a whole number').min(1, 'Quantity must be at least 1'),
  unitPrice: z.number().min(0, 'Unit price cannot be negative'),
});

// The claim an item belongs to is fixed once it is added.
export const ClaimItemPatch = ClaimItemInput.omit({ claimId: true }).partial();
