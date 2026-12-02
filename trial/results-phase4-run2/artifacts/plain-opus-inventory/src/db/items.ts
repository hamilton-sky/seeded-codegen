import { boolean, integer, pgTable, text } from "drizzle-orm/pg-core";

export const items = pgTable("items", {
  id: text("id").primaryKey(),
  sku: text("sku").notNull().unique(),
  name: text("name").notNull(),
  quantity: integer("quantity").notNull().default(0),
  archived: boolean("archived").notNull().default(false),
});

export type ItemRow = typeof items.$inferSelect;
