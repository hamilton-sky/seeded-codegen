import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const volunteers = pgTable("volunteers", {
  id: text("id").primaryKey(),
  fullName: text("full_name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  userName: text("user_name").notNull().unique(),
});

export const shifts = pgTable("shifts", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }).notNull(),
  cap: integer("cap").notNull(),
  status: text("status").notNull().default("open"),
});

export const signups = pgTable("signups", {
  id: text("id").primaryKey(),
  shiftId: text("shift_id").notNull().references(() => shifts.id),
  volunteerId: text("volunteer_id").notNull().references(() => volunteers.id),
  status: text("status").notNull().default("confirmed"),
  signedUpBy: text("signed_up_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});
