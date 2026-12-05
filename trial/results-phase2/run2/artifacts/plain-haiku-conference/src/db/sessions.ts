import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type { Level, SessionStatus, Track } from "../shared/common.ts";
import { rooms } from "./rooms.ts";

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  abstract: text("abstract"),
  roomId: text("room_id").notNull().references(() => rooms.id),
  startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }).notNull(),
  level: text("level").$type<Level>().notNull(),
  tracks: jsonb("tracks").$type<Track[]>().notNull(),
  speakerIds: jsonb("speaker_ids").$type<string[]>().notNull(),
  status: text("status").$type<SessionStatus>().notNull().default("draft"),
});
