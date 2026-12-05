import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { costCentres } from "./costCentres.ts";

export const expenses = pgTable(
  "expenses",
  {
    id: text("id").primaryKey(),
    costCentreId: text("cost_centre_id")
      .notNull()
      .references(() => costCentres.id),
    description: text("description").notNull(),
    category: text("category").notNull(),
    amountCents: integer("amount_cents").notNull(),
    spentOn: text("spent_on").notNull(),
    notes: text("notes"),
    receipt: text("receipt"),
    status: text("status").notNull().default("draft"),
    claimantId: text("claimant_id").notNull(),
    approvedBy: text("approved_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("expenses_cost_centre_idx").on(t.costCentreId),
    index("expenses_status_idx").on(t.status),
  ],
);
