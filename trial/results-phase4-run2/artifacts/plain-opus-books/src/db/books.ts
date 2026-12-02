import { doublePrecision, pgTable, serial, text } from "drizzle-orm/pg-core";

export const books = pgTable("books", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  title: text("title").notNull(),
  author: text("author").notNull(),
  isbn: text("isbn").notNull().unique(),
  price: doublePrecision("price").notNull(),
});

export type BookRow = typeof books.$inferSelect;
