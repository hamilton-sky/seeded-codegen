import { bigserial, index, pgTable, text } from "drizzle-orm/pg-core";
import { projects } from "./projects.ts";

export const tasks = pgTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    seq: bigserial("seq", { mode: "number" }).notNull(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    title: text("title").notNull(),
    status: text("status").notNull().default("todo"),
  },
  (table) => [index("tasks_project_id_idx").on(table.projectId)],
);
