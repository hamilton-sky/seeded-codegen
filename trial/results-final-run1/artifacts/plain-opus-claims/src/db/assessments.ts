import { pgTable, text, doublePrecision, timestamp, index } from "drizzle-orm/pg-core";
import { claims } from "./claims.ts";

export const assessments = pgTable(
  "assessments",
  {
    id: text("id").primaryKey(),
    claimId: text("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    recommendation: text("recommendation").notNull(),
    amount: doublePrecision("amount").notNull(),
    note: text("note"),
    adjusterId: text("adjuster_id").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("assessments_claim_idx").on(t.claimId)],
);
