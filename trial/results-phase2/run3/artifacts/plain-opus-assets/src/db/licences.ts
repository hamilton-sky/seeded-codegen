import { integer, pgTable, serial, text } from "drizzle-orm/pg-core";

export const licences = pgTable("licences", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  product: text("product").notNull(),
  vendorUrl: text("vendor_url"),
  seats: integer("seats").notNull(),
  expiresOn: text("expires_on"),
});
