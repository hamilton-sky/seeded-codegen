import { integer, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";

export const rooms = pgTable(
  "rooms",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    capacity: integer("capacity").notNull(),
  },
  (t) => [uniqueIndex("rooms_name_idx").on(t.name)],
);

export type RoomRow = typeof rooms.$inferSelect;
