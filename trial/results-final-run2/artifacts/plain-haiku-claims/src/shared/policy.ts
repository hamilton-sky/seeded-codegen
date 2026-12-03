import { z } from 'zod';

export const products = ['car', 'home', 'travel'] as const;

export const PolicyInput = z.object({
  number: z.string().trim().min(1, 'Number is required'),
  holder: z.string().trim().min(1, 'Holder is required'),
  product: z.enum(products),
  coverageLimit: z.number().min(0, 'Coverage limit cannot be negative'),
});

export const PolicyPatch = PolicyInput.partial();
