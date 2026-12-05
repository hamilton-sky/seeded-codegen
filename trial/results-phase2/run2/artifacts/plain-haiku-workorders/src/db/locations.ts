import { integer, pgTable, text } from "drizzle-orm/pg-core";

export const locations = pgTable("locations", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  floor: integer("floor").notNull(),
  createdAt: text("created_at").notNull(),
});
