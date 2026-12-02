import { integer, pgTable, text } from "drizzle-orm/pg-core";

export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  customer: text("customer").notNull(),
  status: text("status").notNull().default("draft"),
  total: integer("total").notNull().default(0),
});

export type Order = typeof orders.$inferSelect;
