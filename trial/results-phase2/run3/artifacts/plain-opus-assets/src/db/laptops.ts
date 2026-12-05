import { index, pgTable, serial, text } from "drizzle-orm/pg-core";
import { people } from "./people.ts";

export const laptops = pgTable(
  "laptops",
  {
    id: text("id").primaryKey(),
    seq: serial("seq").notNull(),
    serial: text("serial").notNull(),
    serialKey: text("serial_key").notNull().unique(),
    model: text("model").notNull(),
    purchasedOn: text("purchased_on").notNull(),
    warrantyEnds: text("warranty_ends").notNull(),
    assignedToId: text("assigned_to_id").references(() => people.id),
    status: text("status").notNull(),
  },
  (t) => [index("laptops_assigned_idx").on(t.assignedToId), index("laptops_warranty_idx").on(t.warrantyEnds)],
);
