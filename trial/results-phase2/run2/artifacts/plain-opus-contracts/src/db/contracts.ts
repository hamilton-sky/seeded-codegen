import { bigint, date, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { suppliers } from "./suppliers.ts";

export const contracts = pgTable(
  "contracts",
  {
    id: text("id").primaryKey(),
    supplierId: text("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    title: text("title").notNull(),
    annualValueCents: bigint("annual_value_cents", { mode: "number" }).notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }).notNull(),
    noticeDays: integer("notice_days").notNull(),
    renewalMonths: integer("renewal_months").notNull(),
    owner: text("owner").notNull(),
    document: text("document"),
    notes: text("notes"),
    reference: text("reference").notNull().unique(),
    noticeBy: date("notice_by", { mode: "string" }).notNull(),
    status: text("status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("contracts_supplier_idx").on(t.supplierId), index("contracts_end_idx").on(t.endDate)],
);

/** The last reference number handed out per year, so numbers are never reused. */
export const referenceCounters = pgTable("reference_counters", {
  year: integer("year").primaryKey(),
  last: integer("last").notNull(),
});
