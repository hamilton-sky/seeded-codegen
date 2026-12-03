import { date, integer, pgTable, text } from "drizzle-orm/pg-core";

export const policies = pgTable("policies", {
  id: text("id").primaryKey(),
  number: text("number").notNull().unique(),
  holder: text("holder").notNull(),
  product: text("product").notNull(),
  coverageLimitCents: integer("coverage_limit_cents").notNull(),
});

export const claims = pgTable("claims", {
  id: text("id").primaryKey(),
  policyId: text("policy_id")
    .notNull()
    .references(() => policies.id),
  summary: text("summary").notNull(),
  cause: text("cause").notNull(),
  incidentDate: date("incident_date", { mode: "string" }).notNull(),
  fileBy: date("file_by", { mode: "string" }),
  status: text("status").notNull(),
  claimantId: text("claimant_id").notNull(),
});

export const claimItems = pgTable("claim_items", {
  id: text("id").primaryKey(),
  claimId: text("claim_id")
    .notNull()
    .references(() => claims.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  quantity: integer("quantity").notNull(),
  unitPriceCents: integer("unit_price_cents").notNull(),
  addedBy: text("added_by").notNull(),
});

export const assessments = pgTable("assessments", {
  id: text("id").primaryKey(),
  claimId: text("claim_id")
    .notNull()
    .references(() => claims.id, { onDelete: "cascade" }),
  recommendation: text("recommendation").notNull(),
  amountCents: integer("amount_cents").notNull(),
  note: text("note"),
  adjusterId: text("adjuster_id").notNull(),
});
