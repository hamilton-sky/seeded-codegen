import { z } from "zod";
import { isZonedDateTime } from "./common.ts";

export const STATUSES = ["booked", "arrived", "done", "cancelled", "no-show"] as const;
export type AppointmentStatus = (typeof STATUSES)[number];
export const LENGTHS = [15, 30, 45, 60] as const;
export const MOVES = ["arrive", "finish", "cancel", "no-show"] as const;
export type AppointmentMove = (typeof MOVES)[number];

/** Statuses whose time is taken; cancelled and no-show free it again. */
export const BLOCKING_STATUSES: AppointmentStatus[] = ["booked", "arrived", "done"];

export const zonedDateTime = z
  .string({ error: "Must be a date-time" })
  .refine(isZonedDateTime, "Must be a date-time with a time zone, like 2031-04-10T09:30:00Z");

const id = (label: string) => z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`);
const minutes = z.union(LENGTHS.map((n) => z.literal(n)), { error: "Minutes must be 15, 30, 45 or 60" });
const reason = z.string().max(500, "Reason is at most 500 characters").nullable().optional();

export const appointmentCreateSchema = z.object({
  practitionerId: id("Practitioner"),
  patientId: id("Patient"),
  startsAt: zonedDateTime,
  minutes,
  reason,
});

export const appointmentUpdateSchema = z.object({
  practitionerId: id("Practitioner").optional(),
  patientId: id("Patient").optional(),
  startsAt: zonedDateTime.optional(),
  minutes: minutes.optional(),
  reason,
});

export type AppointmentInput = z.infer<typeof appointmentCreateSchema>;
export type AppointmentPatch = z.infer<typeof appointmentUpdateSchema>;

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
