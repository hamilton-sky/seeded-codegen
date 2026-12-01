import { boolean, pgTable, serial, text } from "drizzle-orm/pg-core";

export const todos = pgTable("todos", {
  id: text("id").primaryKey(),
  // Insertion order, so the list comes back in the order todos were added.
  seq: serial("seq").notNull(),
  title: text("title").notNull(),
  completed: boolean("completed").notNull().default(false),
});
