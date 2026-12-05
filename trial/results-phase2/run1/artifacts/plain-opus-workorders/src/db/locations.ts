import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const locations = pgTable("locations", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  floor: integer("floor").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});
