import { pgTable, serial, text } from "drizzle-orm/pg-core";

export const people = pgTable("people", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  emailKey: text("email_key").notNull().unique(),
  department: text("department").notNull(),
});
