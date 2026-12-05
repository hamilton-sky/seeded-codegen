import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const volunteers = pgTable("volunteers", {
  id: text("id").primaryKey(),
  fullName: text("full_name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  userName: text("user_name").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export type VolunteerRow = typeof volunteers.$inferSelect;
