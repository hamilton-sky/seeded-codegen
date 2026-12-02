import { pgTable, text } from "drizzle-orm/pg-core";
import { rooms } from "./rooms.ts";

export const bookings = pgTable("bookings", {
  id: text("id").primaryKey(),
  roomId: text("room_id")
    .notNull()
    .references(() => rooms.id),
  start: text("start").notNull(),
  end: text("end").notNull(),
  status: text("status").notNull(),
});
