import { z } from "zod";
import { zonedDateTime } from "./common.ts";

export const MINUTE_CHOICES: number[] = [15, 30, 45, 60];

export const APPOINTMENT_STATUSES = ["booked", "arrived", "done", "cancelled", "no-show"] as const;

export const appointmentInput = z.object({
  practitionerId: z.string().min(1, "Required"),
  patientId: z.string().min(1, "Required"),
  startsAt: zonedDateTime,
  minutes: z
    .number({ error: "Must be a number" })
    .refine((n) => MINUTE_CHOICES.includes(n), "Must be 15, 30, 45 or 60"),
  reason: z.string().max(500, "Too long (max 500 characters)").nullish(),
});

export const appointmentPatch = appointmentInput.partial();
