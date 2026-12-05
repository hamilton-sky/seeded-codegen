import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const practitioners = pgTable('practitioners', {
  id: text('id').primaryKey(),
  fullName: text('full_name').notNull(),
  specialty: text('specialty').notNull(),
  phone: text('phone').notNull(),
});

export const patients = pgTable('patients', {
  id: text('id').primaryKey(),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  email: text('email'),
  notes: text('notes'),
});

export const appointments = pgTable('appointments', {
  id: text('id').primaryKey(),
  practitionerId: text('practitioner_id')
    .notNull()
    .references(() => practitioners.id),
  patientId: text('patient_id')
    .notNull()
    .references(() => patients.id),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  minutes: integer('minutes').notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  reason: text('reason'),
  status: text('status').notNull(),
  bookedBy: text('booked_by').notNull(),
});
