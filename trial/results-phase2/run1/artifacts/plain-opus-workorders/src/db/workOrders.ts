import { index, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { locations } from "./locations.ts";
import { files } from "./files.ts";

export const workOrders = pgTable(
  "work_orders",
  {
    id: text("id").primaryKey(),
    seq: serial("seq").notNull().unique(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id),
    title: text("title").notNull(),
    details: text("details"),
    priority: text("priority").notNull(),
    photo: text("photo").references(() => files.id),
    status: text("status").notNull(),
    reportedBy: text("reported_by").notNull(),
    assigneeId: text("assignee_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
    dueBy: timestamp("due_by", { withTimezone: true, mode: "date" }).notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true, mode: "date" }),
  },
  (t) => [index("work_orders_due_by_idx").on(t.dueBy), index("work_orders_location_idx").on(t.locationId)],
);
