import { pgTable, text } from "drizzle-orm/pg-core";

export const speakers = pgTable("speakers", {
  id: text("id").primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull().unique(),
  bio: text("bio"),
  website: text("website"),
});
