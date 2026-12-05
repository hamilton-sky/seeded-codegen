import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { organisations } from "./organisations.ts";

export const proposals = pgTable("proposals", {
  id: text("id").primaryKey(),
  organisationId: text("organisation_id")
    .notNull()
    .references(() => organisations.id),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  amountCents: integer("amount_cents").notNull(),
  status: text("status").notNull().default("draft"),
  applicantId: text("applicant_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
