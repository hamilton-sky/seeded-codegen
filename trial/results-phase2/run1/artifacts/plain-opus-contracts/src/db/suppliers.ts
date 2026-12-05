import { pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const suppliers = pgTable(
  "suppliers",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    website: text("website"),
    phone: text("phone"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("suppliers_name_unique").on(t.name)],
);

export type SupplierRow = typeof suppliers.$inferSelect;
