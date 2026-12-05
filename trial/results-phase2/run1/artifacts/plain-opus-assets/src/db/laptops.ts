import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { people } from "./people.ts";

export const laptops = pgTable(
  "laptops",
  {
    id: text("id").primaryKey(),
    serial: text("serial").notNull(),
    /** The serial uppercased: ABC123 and abc123 are one laptop. */
    serialKey: text("serial_key").notNull().unique(),
    model: text("model").notNull(),
    purchasedOn: text("purchased_on").notNull(),
    warrantyEnds: text("warranty_ends").notNull(),
    /** Who has it. Kept while the laptop is in repair, so it goes back to them. */
    assignedToId: text("assigned_to_id").references(() => people.id),
    status: text("status").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("laptops_assigned_to_idx").on(t.assignedToId), index("laptops_warranty_idx").on(t.warrantyEnds)],
);
