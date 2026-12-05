import { date, integer, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";

export const people = pgTable("people", {
  id: text("id").primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  emailKey: text("email_key").notNull().unique(),
  department: text("department").notNull(),
});

export const laptops = pgTable("laptops", {
  id: text("id").primaryKey(),
  serial: text("serial").notNull(),
  serialKey: text("serial_key").notNull().unique(),
  model: text("model").notNull(),
  purchasedOn: date("purchased_on", { mode: "string" }).notNull(),
  warrantyEnds: date("warranty_ends", { mode: "string" }).notNull(),
  assignedToId: text("assigned_to_id").references(() => people.id),
  status: text("status").notNull(),
});

export const licences = pgTable("licences", {
  id: text("id").primaryKey(),
  product: text("product").notNull(),
  vendorUrl: text("vendor_url"),
  seats: integer("seats").notNull(),
  expiresOn: date("expires_on", { mode: "string" }),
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
  (t) => [uniqueIndex("licence_seats_licence_person_idx").on(t.licenceId, t.personId)],
);
