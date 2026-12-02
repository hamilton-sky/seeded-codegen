import { integer, pgTable, text } from "drizzle-orm/pg-core";
import { orders } from "./orders.ts";
import { products } from "./products.ts";

export const orderLines = pgTable("order_lines", {
  id: text("id").primaryKey(),
  orderId: text("order_id")
    .notNull()
    .references(() => orders.id),
  productId: text("product_id")
    .notNull()
    .references(() => products.id),
  quantity: integer("quantity").notNull(),
});

export type OrderLine = typeof orderLines.$inferSelect;
