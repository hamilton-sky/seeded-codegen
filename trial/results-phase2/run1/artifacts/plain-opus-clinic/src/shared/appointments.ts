import { z } from "zod";
import { zonedDateTime } from "./common.ts";

export const MINUTES = [15, 30, 45, 60] as const;
export const STATUSES = ["booked", "arrived", "done", "cancelled", "no-show"] as const;
export type Status = (typeof STATUSES)[number];
export const MOVES = ["arrive", "finish", "cancel", "no-show"] as const;
export type Move = (typeof MOVES)[number];

/** Statuses whose time is free again. */
export const FREEING_STATUSES: readonly Status[] = ["cancelled", "no-show"];

const minutesMessage = "Minutes must be 15, 30, 45 or 60";

export const appointmentCreate = z.object({
  practitionerId: z.string({ error: "Practitioner is required" }).min(1, "Practitioner is required"),
  patientId: z.string({ error: "Patient is required" }).min(1, "Patient is required"),
  startsAt: zonedDateTime("Starts at").refine(
    (v) => Date.parse(v) >= Date.now(),
    "Starts at cannot be in the past",
  ),
  minutes: z
    .number({ error: minutesMessage })
    .refine((v) => (MINUTES as readonly number[]).includes(v), minutesMessage),
  reason: z
    .string({ error: "Reason must be text" })
    .max(500, "Reason may be at most 500 characters")
    .nullable()
    .optional(),
});

export const appointmentUpdate = appointmentCreate.partial();

export type AppointmentInput = z.infer<typeof appointmentCreate>;
