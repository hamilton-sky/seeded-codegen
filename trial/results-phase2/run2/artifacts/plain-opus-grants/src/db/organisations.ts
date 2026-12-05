import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const organisations = pgTable("organisations", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  website: text("website"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
