import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { practitioners } from "./practitioners.ts";
import { patients } from "./patients.ts";

export const appointments = pgTable(
  "appointments",
  {
    id: text("id").primaryKey(),
    practitionerId: text("practitioner_id")
      .notNull()
      .references(() => practitioners.id, { onDelete: "restrict" }),
    patientId: text("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "restrict" }),
    startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }).notNull(),
    minutes: integer("minutes").notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }).notNull(),
    reason: text("reason"),
    status: text("status").notNull(),
    bookedBy: text("booked_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    index("appointments_starts_at_idx").on(t.startsAt),
    index("appointments_practitioner_idx").on(t.practitionerId),
    index("appointments_patient_idx").on(t.patientId),
  ],
);

export type AppointmentRow = typeof appointments.$inferSelect;
