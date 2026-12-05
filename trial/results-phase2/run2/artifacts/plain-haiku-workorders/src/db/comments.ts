import { pgTable, text } from "drizzle-orm/pg-core";
import { workOrders } from "./work-orders.ts";

export const comments = pgTable("comments", {
  id: text("id").primaryKey(),
  workOrderId: text("work_order_id")
    .notNull()
    .references(() => workOrders.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  authorId: text("author_id").notNull(),
  createdAt: text("created_at").notNull(),
});
