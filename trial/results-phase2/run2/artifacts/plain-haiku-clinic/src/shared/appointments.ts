import { z } from "zod";
import { zonedDateTime } from "./datetime.ts";

export const appointmentStatuses = ["booked", "arrived", "done", "cancelled", "no-show"] as const;
export type AppointmentStatus = (typeof appointmentStatuses)[number];

export const appointmentLengths = [15, 30, 45, 60] as const;

const minutes = z
  .number({ error: "must be a whole number of minutes" })
  .refine((m) => (appointmentLengths as readonly number[]).includes(m), "must be 15, 30, 45 or 60");

export const appointmentCreate = z.object({
  practitionerId: z.string().min(1, "is required"),
  patientId: z.string().min(1, "is required"),
  startsAt: zonedDateTime,
  minutes,
  reason: z.string().max(500, "is at most 500 characters").nullish(),
});

export const appointmentPatch = appointmentCreate.partial();
