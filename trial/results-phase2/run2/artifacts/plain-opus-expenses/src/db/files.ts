import { integer, pgTable, text } from "drizzle-orm/pg-core";

export const files = pgTable("files", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  size: integer("size").notNull(),
  contentType: text("content_type").notNull(),
  data: text("data").notNull(),
  uploadedBy: text("uploaded_by"),
});
