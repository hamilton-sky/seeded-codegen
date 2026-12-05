import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { suppliers } from "./suppliers.ts";
import { files } from "./files.ts";

export const contracts = pgTable(
  "contracts",
  {
    id: text("id").primaryKey(),
    supplierId: text("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    title: text("title").notNull(),
    /** Yearly value in whole euro cents. */
    annualValueCents: integer("annual_value_cents").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    noticeDays: integer("notice_days").notNull().default(60),
    renewalMonths: integer("renewal_months").notNull().default(12),
    owner: text("owner").notNull(),
    document: text("document").references(() => files.id),
    notes: text("notes"),
    reference: text("reference").notNull(),
    /** endDate less noticeDays, kept in step by the server so it can be filtered. */
    noticeBy: text("notice_by").notNull(),
    status: text("status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("contracts_reference_unique").on(t.reference),
    index("contracts_supplier_idx").on(t.supplierId),
    index("contracts_end_date_idx").on(t.endDate),
    index("contracts_notice_by_idx").on(t.noticeBy),
  ],
);

/** One row per year: the last contract number handed out that year. */
export const referenceCounters = pgTable("reference_counters", {
  year: integer("year").primaryKey(),
  last: integer("last").notNull(),
});

export type ContractRow = typeof contracts.$inferSelect;
