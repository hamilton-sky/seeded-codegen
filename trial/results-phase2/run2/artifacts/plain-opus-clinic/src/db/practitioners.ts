import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const practitioners = pgTable("practitioners", {
  id: text("id").primaryKey(),
  fullName: text("full_name").notNull(),
  specialty: text("specialty").notNull(),
  phone: text("phone").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export type PractitionerRow = typeof practitioners.$inferSelect;
