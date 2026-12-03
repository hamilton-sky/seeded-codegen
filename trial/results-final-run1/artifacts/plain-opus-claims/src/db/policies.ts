import { pgTable, text, doublePrecision, timestamp } from "drizzle-orm/pg-core";

export const policies = pgTable("policies", {
  id: text("id").primaryKey(),
  number: text("number").notNull().unique(),
  holder: text("holder").notNull(),
  product: text("product").notNull(),
  coverageLimit: doublePrecision("coverage_limit").notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
});
