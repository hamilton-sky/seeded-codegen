import { sql } from "drizzle-orm";
import { check, integer, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";
import type { AppointmentStatus } from "../shared/appointments.ts";
import { patients } from "./patients.ts";
import { practitioners } from "./practitioners.ts";

export const appointments = pgTable(
  "appointments",
  {
    id: text("id").primaryKey(),
    practitionerId: text("practitioner_id")
      .notNull()
      .references(() => practitioners.id),
    patientId: text("patient_id")
      .notNull()
      .references(() => patients.id),
    startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }).notNull(),
    minutes: integer("minutes").notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }).notNull(),
    reason: varchar("reason", { length: 500 }),
    status: text("status").$type<AppointmentStatus>().notNull(),
    bookedBy: text("booked_by").notNull(),
  },
  (t) => [
    check("appointments_minutes_check", sql`${t.minutes} IN (15, 30, 45, 60)`),
    check("appointments_status_check", sql`${t.status} IN ('booked', 'arrived', 'done', 'cancelled', 'no-show')`),
  ],
);
