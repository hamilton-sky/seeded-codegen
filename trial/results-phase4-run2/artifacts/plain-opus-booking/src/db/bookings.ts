import { index, pgTable, text } from "drizzle-orm/pg-core";
import { rooms } from "./rooms.ts";

export const bookings = pgTable(
  "bookings",
  {
    id: text("id").primaryKey(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id),
    start: text("start_date").notNull(),
    end: text("end_date").notNull(),
    status: text("status", { enum: ["active", "cancelled"] }).notNull().default("active"),
  },
  (t) => [index("bookings_room_id_idx").on(t.roomId)],
);
