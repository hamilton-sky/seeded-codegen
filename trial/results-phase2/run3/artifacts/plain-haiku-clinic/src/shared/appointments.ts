import { z } from 'zod';
import { zonedDateTime } from './time.ts';

export const STATUSES = ['booked', 'arrived', 'done', 'cancelled', 'no-show'] as const;
export const MINUTE_CHOICES = [15, 30, 45, 60] as const;

const minutes = z
  .number()
  .refine((value) => (MINUTE_CHOICES as readonly number[]).includes(value), {
    message: 'minutes must be 15, 30, 45 or 60',
  });

export const appointmentCreate = z.object({
  practitionerId: z.string().min(1, { message: 'practitionerId is required' }),
  patientId: z.string().min(1, { message: 'patientId is required' }),
  startsAt: zonedDateTime,
  minutes,
  reason: z
    .string()
    .max(500, { message: 'reason must be at most 500 characters' })
    .nullable()
    .optional(),
});

export const appointmentPatch = appointmentCreate.partial();
