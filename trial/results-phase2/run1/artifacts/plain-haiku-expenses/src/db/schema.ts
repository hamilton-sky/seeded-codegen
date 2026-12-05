import { integer, pgTable, text } from "drizzle-orm/pg-core";

export const files = pgTable("files", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  size: integer("size").notNull(),
  contentType: text("content_type").notNull(),
  // The file's bytes, base64 encoded.
  data: text("data").notNull(),
});

export const costCentres = pgTable("cost_centres", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  budgetCents: integer("budget_cents").notNull(),
});

export const expenses = pgTable("expenses", {
  id: text("id").primaryKey(),
  costCentreId: text("cost_centre_id").notNull().references(() => costCentres.id),
  description: text("description").notNull(),
  category: text("category").notNull(),
  amountCents: integer("amount_cents").notNull(),
  // YYYY-MM-DD, so text comparison orders days correctly.
  spentOn: text("spent_on").notNull(),
  notes: text("notes"),
  receiptId: text("receipt_id").references(() => files.id),
  status: text("status").notNull(),
  claimantId: text("claimant_id").notNull(),
  approvedBy: text("approved_by"),
});

export type CostCentreRow = typeof costCentres.$inferSelect;
export type ExpenseRow = typeof expenses.$inferSelect;
export type FileRow = typeof files.$inferSelect;
