import { pgTable, text } from "drizzle-orm/pg-core";

export const practitioners = pgTable("practitioners", {
  id: text("id").primaryKey(),
  fullName: text("full_name").notNull(),
  specialty: text("specialty").notNull(),
  phone: text("phone").notNull(),
});
