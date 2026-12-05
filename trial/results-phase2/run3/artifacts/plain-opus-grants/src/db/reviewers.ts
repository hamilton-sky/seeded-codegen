import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { organisations } from "./organisations.ts";

export const reviewers = pgTable("reviewers", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  userName: text("user_name").notNull().unique(),
  fullName: text("full_name").notNull(),
  organisationId: text("organisation_id")
    .notNull()
    .references(() => organisations.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
