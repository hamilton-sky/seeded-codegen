import { customType, date, integer, pgTable, text } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

// Uploaded signed copies (PDF).
export const files = pgTable("files", {
  id: text("id").primaryKey(),
  filename: text("filename").notNull(),
  contentType: text("content_type").notNull(),
  data: bytea("data").notNull(),
});

export const suppliers = pgTable("suppliers", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  website: text("website"),
  phone: text("phone"),
});

export const contracts = pgTable("contracts", {
  id: text("id").primaryKey(),
  supplierId: text("supplier_id")
    .notNull()
    .references(() => suppliers.id),
  reference: text("reference").notNull().unique(),
  title: text("title").notNull(),
  // Money is stored in whole cents; the API speaks euros as a JSON number.
  annualValueCents: integer("annual_value_cents").notNull(),
  startDate: date("start_date", { mode: "string" }).notNull(),
  endDate: date("end_date", { mode: "string" }).notNull(),
  noticeDays: integer("notice_days").notNull(),
  renewalMonths: integer("renewal_months").notNull(),
  // Last day notice can be given: endDate minus noticeDays. Kept in step on every write.
  noticeBy: date("notice_by", { mode: "string" }).notNull(),
  owner: text("owner").notNull(),
  documentId: text("document_id").references(() => files.id),
  notes: text("notes"),
  status: text("status", { enum: ["draft", "active", "terminated", "expired"] }).notNull(),
});

// Per-year counter for contract references (CT-<year>-<n>).
export const referenceCounters = pgTable("reference_counters", {
  year: integer("year").primaryKey(),
  next: integer("next").notNull(),
});
