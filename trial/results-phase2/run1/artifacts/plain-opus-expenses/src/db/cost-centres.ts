import { integer, pgTable, serial, text } from "drizzle-orm/pg-core";

export const costCentres = pgTable("cost_centres", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  budgetCents: integer("budget_cents").notNull(),
});

export type CostCentreRow = typeof costCentres.$inferSelect;
