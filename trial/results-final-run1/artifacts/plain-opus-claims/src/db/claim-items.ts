import { pgTable, text, integer, doublePrecision, timestamp, index } from "drizzle-orm/pg-core";
import { claims } from "./claims.ts";

export const claimItems = pgTable(
  "claim_items",
  {
    id: text("id").primaryKey(),
    claimId: text("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    quantity: integer("quantity").notNull(),
    unitPrice: doublePrecision("unit_price").notNull(),
    amount: doublePrecision("amount").notNull(),
    addedBy: text("added_by").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("claim_items_claim_idx").on(t.claimId)],
);
