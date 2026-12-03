import { boolean, integer, pgTable, text } from "drizzle-orm/pg-core";
import { applications } from "./applications.ts";

export const interviews = pgTable("interviews", {
  id: text("id").primaryKey(),
  applicationId: text("application_id")
    .notNull()
    .references(() => applications.id, { onDelete: "cascade" }),
  score: integer("score").notNull(),
  passed: boolean("passed").notNull(),
  notes: text("notes"),
  interviewerId: text("interviewer_id").notNull(),
  createdAt: text("created_at").notNull(),
});

export type InterviewRow = typeof interviews.$inferSelect;
