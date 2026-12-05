import { integer, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// Dates are stored as YYYY-MM-DD text; the zod schemas check them, and text
// comparison of that format is date order.

export const people = pgTable(
  "people",
  {
    id: text("id").primaryKey(),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    department: text("department").notNull(),
  },
  (t) => [uniqueIndex("people_email_uq").on(sql`lower(${t.email})`)],
);

export const laptops = pgTable(
  "laptops",
  {
    id: text("id").primaryKey(),
    serial: text("serial").notNull(),
    model: text("model").notNull(),
    purchasedOn: text("purchased_on").notNull(),
    warrantyEnds: text("warranty_ends").notNull(),
    assignedToId: text("assigned_to_id").references(() => people.id),
    status: text("status").notNull(),
  },
  (t) => [uniqueIndex("laptops_serial_uq").on(sql`lower(${t.serial})`)],
);

export const licences = pgTable("licences", {
  id: text("id").primaryKey(),
  product: text("product").notNull(),
  vendorUrl: text("vendor_url"),
  seats: integer("seats").notNull(),
  expiresOn: text("expires_on"),
});

export const licenceSeats = pgTable(
  "licence_seats",
  {
    id: text("id").primaryKey(),
    licenceId: text("licence_id")
      .notNull()
      .references(() => licences.id, { onDelete: "cascade" }),
    personId: text("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
  },
  (t) => [uniqueIndex("licence_seats_uq").on(t.licenceId, t.personId)],
);
