import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const speakers = pgTable("speakers", {
  id: text("id").primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull().unique(),
  bio: text("bio"),
  website: text("website"),
});

export const rooms = pgTable("rooms", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  capacity: integer("capacity").notNull(),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  abstract: text("abstract"),
  roomId: text("room_id")
    .notNull()
    .references(() => rooms.id),
  startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }).notNull(),
  level: text("level").notNull(),
  tracks: text("tracks").array().notNull(),
  speakerIds: text("speaker_ids").array().notNull(),
  status: text("status").notNull(),
});
