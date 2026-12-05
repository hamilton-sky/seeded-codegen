import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const costCentres = pgTable("cost_centres", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  budgetCents: integer("budget_cents").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
