import { z } from "zod";
import { optionalText, zonedDateTime } from "./common.ts";

export const MINUTES = [15, 30, 45, 60] as const;
export const STATUSES = ["booked", "arrived", "done", "cancelled", "no-show"] as const;
export type AppointmentStatus = (typeof STATUSES)[number];
/** Statuses whose time stays taken. Cancelled and no-show free it again. */
export const BLOCKING_STATUSES: AppointmentStatus[] = ["booked", "arrived", "done"];

export const MOVES = ["arrive", "finish", "cancel", "no-show"] as const;
export type AppointmentMove = (typeof MOVES)[number];

const minutesField = z
  .number({ error: "Minutes must be 15, 30, 45 or 60" })
  .refine((n) => (MINUTES as readonly number[]).includes(n), {
    message: "Minutes must be 15, 30, 45 or 60",
  });

export const appointmentCreateSchema = z.object({
  practitionerId: z
    .string({ error: "Practitioner is required" })
    .trim()
    .min(1, "Practitioner is required"),
  patientId: z.string({ error: "Patient is required" }).trim().min(1, "Patient is required"),
  startsAt: zonedDateTime("Starts at"),
  minutes: minutesField,
  reason: optionalText("Reason", 500),
});

/** Only the time, the length and the reason change; who it is with is fixed. */
export const appointmentUpdateSchema = z.object({
  startsAt: zonedDateTime("Starts at").optional(),
  minutes: minutesField.optional(),
  reason: optionalText("Reason", 500),
});

export type AppointmentInput = z.infer<typeof appointmentCreateSchema>;

export interface Appointment {
  id: string;
  practitionerId: string;
  patientId: string;
  startsAt: string;
  minutes: number;
  endsAt: string;
  reason: string | null;
  status: AppointmentStatus;
  bookedBy: string;
}

export interface Page<T> {
  items: T[];
  total: number;
}
