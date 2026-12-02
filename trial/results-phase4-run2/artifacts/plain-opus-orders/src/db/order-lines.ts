import { integer, pgTable, serial, text } from "drizzle-orm/pg-core";
import { orders } from "./orders.ts";
import { products } from "./products.ts";

export const orderLines = pgTable("order_lines", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  orderId: text("order_id")
    .notNull()
    .references(() => orders.id),
  productId: text("product_id")
    .notNull()
    .references(() => products.id),
  quantity: integer("quantity").notNull(),
});
