import { pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";

export const candidates = pgTable(
  "candidates",
  {
    id: text("id").primaryKey(),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    source: text("source").notNull(),
    phone: text("phone"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("candidates_email_idx").on(t.email)],
);
