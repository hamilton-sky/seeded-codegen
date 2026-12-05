import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const licences = pgTable("licences", {
  id: text("id").primaryKey(),
  product: text("product").notNull(),
  vendorUrl: text("vendor_url"),
  seats: integer("seats").notNull(),
  expiresOn: text("expires_on"),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
});
