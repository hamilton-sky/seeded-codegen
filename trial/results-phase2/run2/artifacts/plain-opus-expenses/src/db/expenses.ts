import { index, integer, pgTable, serial, text } from "drizzle-orm/pg-core";
import { costCentres } from "./cost-centres.ts";

export const expenses = pgTable(
  "expenses",
  {
    id: text("id").primaryKey(),
    seq: serial("seq").notNull(),
    costCentreId: text("cost_centre_id")
      .notNull()
      .references(() => costCentres.id),
    description: text("description").notNull(),
    category: text("category").notNull(),
    amountCents: integer("amount_cents").notNull(),
    spentOn: text("spent_on").notNull(),
    notes: text("notes"),
    receipt: text("receipt"),
    status: text("status").notNull(),
    claimantId: text("claimant_id").notNull(),
    approvedBy: text("approved_by"),
  },
  (t) => [index("expenses_cost_centre_idx").on(t.costCentreId), index("expenses_status_idx").on(t.status)],
);

export type ExpenseRow = typeof expenses.$inferSelect;
