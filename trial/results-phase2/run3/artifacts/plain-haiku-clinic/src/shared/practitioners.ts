import { z } from 'zod';

export const SPECIALTIES = ['physio', 'dental', 'general'] as const;

export const practitionerCreate = z.object({
  fullName: z.string().trim().min(1, { message: 'fullName is required' }),
  specialty: z.enum(SPECIALTIES, { message: 'specialty must be physio, dental or general' }),
  phone: z.string().trim().min(1, { message: 'phone is required' }),
});

export const practitionerPatch = practitionerCreate.partial();
