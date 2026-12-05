import { integer, pgTable, serial, text } from "drizzle-orm/pg-core";

export const files = pgTable("files", {
  id: text("id").primaryKey(),
  seq: serial("seq").notNull(),
  name: text("name").notNull(),
  size: integer("size").notNull(),
  contentType: text("content_type").notNull(),
  data: text("data").notNull(),
});

export type FileRow = typeof files.$inferSelect;
