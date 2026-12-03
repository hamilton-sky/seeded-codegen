import { pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";

export const candidates = pgTable(
  "candidates",
  {
    id: text("id").primaryKey(),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    emailKey: text("email_key").notNull(),
    source: text("source").notNull(),
    phone: text("phone"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("candidates_email_key").on(t.emailKey)],
);

export type CandidateRow = typeof candidates.$inferSelect;
