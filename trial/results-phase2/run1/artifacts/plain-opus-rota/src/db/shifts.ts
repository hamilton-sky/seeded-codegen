import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const shifts = pgTable("shifts", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  cap: integer("cap").notNull(),
  status: text("status").notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ShiftRow = typeof shifts.$inferSelect;
