import { integer, pgTable, serial, text } from "drizzle-orm/pg-core";

export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  customer: text("customer").notNull(),
  status: text("status", { enum: ["draft", "placed", "cancelled"] }).notNull().default("draft"),
  total: integer("total").notNull().default(0),
});
