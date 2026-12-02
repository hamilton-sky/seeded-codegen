import { boolean, pgTable, text } from "drizzle-orm/pg-core";
import { authors } from "./authors.ts";

export const posts = pgTable("posts", {
  id: text("id").primaryKey(),
  authorId: text("author_id")
    .notNull()
    .references(() => authors.id),
  title: text("title").notNull(),
  body: text("body").notNull(),
  published: boolean("published").notNull().default(false),
});
