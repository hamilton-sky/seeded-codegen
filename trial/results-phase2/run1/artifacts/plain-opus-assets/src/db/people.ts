import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const people = pgTable("people", {
  id: text("id").primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  /** The email lowercased: one person per address, whatever the case. */
  emailKey: text("email_key").notNull().unique(),
  department: text("department").notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
});
