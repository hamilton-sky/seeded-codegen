import { z } from 'zod';

export const patientCreate = z.object({
  fullName: z.string().trim().min(1, { message: 'fullName is required' }),
  phone: z.string().trim().min(1, { message: 'phone is required' }),
  email: z.email({ message: 'email must be a valid email address' }).nullable().optional(),
  notes: z
    .string()
    .max(2000, { message: 'notes must be at most 2000 characters' })
    .nullable()
    .optional(),
});

export const patientPatch = patientCreate.partial();
