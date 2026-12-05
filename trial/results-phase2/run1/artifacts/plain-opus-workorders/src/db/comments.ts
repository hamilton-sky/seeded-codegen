import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { workOrders } from "./workOrders.ts";

export const comments = pgTable(
  "comments",
  {
    id: text("id").primaryKey(),
    workOrderId: text("work_order_id")
      .notNull()
      .references(() => workOrders.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    authorId: text("author_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("comments_work_order_idx").on(t.workOrderId)],
);
