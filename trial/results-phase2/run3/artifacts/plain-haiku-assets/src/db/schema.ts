import { integer, serial, text, unique, pgTable } from "drizzle-orm/pg-core";

// Dates are stored as YYYY-MM-DD text: they compare as strings and come back unchanged.

export const people = pgTable("people", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  department: text("department").notNull(),
});

export const licences = pgTable("licences", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  product: text("product").notNull(),
  vendorUrl: text("vendor_url"),
  seats: integer("seats").notNull(),
  expiresOn: text("expires_on"),
});

export const laptops = pgTable("laptops", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  serial: text("serial").notNull(),
  model: text("model").notNull(),
  purchasedOn: text("purchased_on").notNull(),
  warrantyEnds: text("warranty_ends").notNull(),
  assignedToId: text("assigned_to_id").references(() => people.id),
  status: text("status").notNull(),
});

export const licenceSeats = pgTable(
  "licence_seats",
  {
    id: text("id").primaryKey(),
    seq: serial("seq").notNull(),
    licenceId: text("licence_id")
      .notNull()
      .references(() => licences.id, { onDelete: "cascade" }),
    personId: text("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
  },
  (t) => [unique("licence_seats_licence_person").on(t.licenceId, t.personId)],
);
