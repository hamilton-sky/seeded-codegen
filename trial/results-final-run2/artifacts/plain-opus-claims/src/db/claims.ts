import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { policies } from "./policies.ts";

export const claims = pgTable("claims", {
  id: text("id").primaryKey(),
  policyId: text("policy_id")
    .notNull()
    .references(() => policies.id),
  summary: text("summary").notNull(),
  cause: text("cause").notNull(),
  incidentDate: text("incident_date").notNull(),
  fileBy: text("file_by"),
  status: text("status").notNull().default("draft"),
  claimantId: text("claimant_id").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
