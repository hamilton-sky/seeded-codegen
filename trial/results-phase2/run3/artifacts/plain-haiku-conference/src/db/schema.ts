import { integer, primaryKey, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { randomUUID } from "node:crypto";

const id = () => text("id").primaryKey().$defaultFn(() => randomUUID());

export const speakers = pgTable("speakers", {
  id: id(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  bio: text("bio"),
  website: text("website"),
});

export const rooms = pgTable("rooms", {
  id: id(),
  name: text("name").notNull(),
  capacity: integer("capacity").notNull(),
});

export const sessions = pgTable("sessions", {
  id: id(),
  title: text("title").notNull(),
  abstract: text("abstract"),
  roomId: text("room_id")
    .notNull()
    .references(() => rooms.id),
  startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }).notNull(),
  level: text("level").notNull(),
  status: text("status").notNull(),
});

export const sessionTracks = pgTable(
  "session_tracks",
  {
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    track: text("track").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.track] })],
);

export const sessionSpeakers = pgTable(
  "session_speakers",
  {
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    speakerId: text("speaker_id")
      .notNull()
      .references(() => speakers.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.speakerId] })],
);
