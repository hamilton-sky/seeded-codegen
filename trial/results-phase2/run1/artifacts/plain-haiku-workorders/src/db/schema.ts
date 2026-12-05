import { customType, integer, pgSequence, pgTable, text, timestamp } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => "bytea",
});

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const workOrderNumber = pgSequence("work_order_number_seq", { startWith: 1 });

export const locations = pgTable("locations", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  floor: integer("floor").notNull(),
});

export const files = pgTable("files", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  createdAt: instant("created_at").notNull(),
});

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
  createdAt: instant("created_at").notNull(),
  dueBy: instant("due_by").notNull(),
  closedAt: instant("closed_at"),
});

export const comments = pgTable("comments", {
  id: text("id").primaryKey(),
  workOrderId: text("work_order_id").notNull().references(() => workOrders.id),
  body: text("body").notNull(),
  authorId: text("author_id").notNull(),
  createdAt: instant("created_at").notNull(),
});
