import { bigserial, pgTable, text } from "drizzle-orm/pg-core";

export const projects = pgTable("projects", {
  id: text("id").primaryKey(),
  seq: bigserial("seq", { mode: "number" }).notNull(),
  name: text("name").notNull(),
  status: text("status").notNull().default("open"),
});
