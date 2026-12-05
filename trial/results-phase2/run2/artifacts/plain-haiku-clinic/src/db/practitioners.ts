import { sql } from "drizzle-orm";
import { check, pgTable, text } from "drizzle-orm/pg-core";
import type { Specialty } from "../shared/practitioners.ts";

export const practitioners = pgTable(
  "practitioners",
  {
    id: text("id").primaryKey(),
    fullName: text("full_name").notNull(),
    specialty: text("specialty").$type<Specialty>().notNull(),
    phone: text("phone").notNull(),
  },
  (t) => [check("practitioners_specialty_check", sql`${t.specialty} IN ('physio', 'dental', 'general')`)],
);
