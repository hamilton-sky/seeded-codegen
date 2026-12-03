import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const openings = pgTable("openings", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  department: text("department").notNull(),
  location: text("location").notNull(),
  headcount: integer("headcount").notNull(),
  closesOn: text("closes_on"),
  status: text("status").notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
