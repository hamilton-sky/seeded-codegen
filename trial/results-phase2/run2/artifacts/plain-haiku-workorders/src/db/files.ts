import { integer, pgTable, text } from "drizzle-orm/pg-core";

// Uploaded photos. The bytes are kept base64-encoded in the row.
export const files = pgTable("files", {
  id: text("id").primaryKey(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  data: text("data").notNull(),
  createdAt: text("created_at").notNull(),
});
