import { customType, integer, pgTable, text } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Uint8Array }>({
  dataType: () => "bytea",
  toDriver: (v: Buffer) => v,
  fromDriver: (v: Uint8Array) => Buffer.from(v),
});

export const suppliers = pgTable("suppliers", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  website: text("website"),
  phone: text("phone"),
});

export const files = pgTable("files", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
});

// Dates are stored as YYYY-MM-DD text: the format sorts and compares correctly.
export const contracts = pgTable("contracts", {
  id: text("id").primaryKey(),
  reference: text("reference").notNull().unique(),
  supplierId: text("supplier_id").notNull().references(() => suppliers.id),
  title: text("title").notNull(),
  annualCents: integer("annual_cents").notNull(),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  noticeDays: integer("notice_days").notNull(),
  renewalMonths: integer("renewal_months").notNull(),
  noticeBy: text("notice_by").notNull(),
  owner: text("owner").notNull(),
  documentId: text("document_id").references(() => files.id),
  notes: text("notes"),
  status: text("status").notNull().default("draft"),
});

// One row per year: the last contract number handed out that year.
export const referenceCounters = pgTable("reference_counters", {
  year: integer("year").primaryKey(),
  last: integer("last").notNull(),
});
