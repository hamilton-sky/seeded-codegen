import { index, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { rooms } from "./rooms.ts";
import { speakers } from "./speakers.ts";

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    abstract: text("abstract"),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "restrict" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    level: text("level").notNull(),
    tracks: text("tracks").array().notNull(),
    status: text("status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_starts_at_idx").on(t.startsAt), index("sessions_room_idx").on(t.roomId)],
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
  (t) => [primaryKey({ columns: [t.sessionId, t.speakerId] }), index("session_speakers_speaker_idx").on(t.speakerId)],
);

export type SessionRow = typeof sessions.$inferSelect;
