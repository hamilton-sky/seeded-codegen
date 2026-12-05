import { pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";
import { licences } from "./licences.ts";
import { people } from "./people.ts";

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
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [unique("licence_seats_licence_person").on(t.licenceId, t.personId)],
);
