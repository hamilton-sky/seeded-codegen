import { pgTable, text } from "drizzle-orm/pg-core";
import { files } from "./files.ts";
import { locations } from "./locations.ts";

// Times are ISO-8601 UTC strings (e.g. 2031-04-10T09:30:00.000Z), which sort correctly as text.
export const workOrders = pgTable("work_orders", {
  id: text("id").primaryKey(),
  number: text("number").notNull().unique(),
  locationId: text("location_id").notNull().references(() => locations.id),
  title: text("title").notNull(),
  details: text("details"),
  priority: text("priority").notNull(),
  photo: text("photo").references(() => files.id),
  status: text("status").notNull(),
  reportedBy: text("reported_by").notNull(),
  assigneeId: text("assignee_id"),
  createdAt: text("created_at").notNull(),
  dueBy: text("due_by").notNull(),
  closedAt: text("closed_at"),
});
