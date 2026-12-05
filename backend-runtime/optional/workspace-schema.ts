// The tables of workspaces: the workspaces, who is in each and with which role, and which workspace each session has
// open. Copied as is into a generated app (src/db/workspace-schema.ts) only when the spec says `auth.workspaces`.
import { pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";
import { createdAt, id } from "./columns.ts";
import { session, user } from "./auth-schema.ts";

export const workspace = pgTable("auth_workspace", {
  id: id(),
  createdAt: createdAt(),
  name: text("name").notNull(),
  /** The user who created it (the first admin); not a reference, so removing a user never removes a workspace. */
  createdBy: text("created_by"),
});

/** One person in one workspace, with the role they have there (`admin`, one of the spec's roles, or none). */
export const membership = pgTable(
  "auth_membership",
  {
    id: id(),
    createdAt: createdAt(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    role: text("role"),
  },
  (t) => [unique("auth_membership_user_workspace").on(t.userId, t.workspaceId)],
);

/** The workspace each session has open. A session without a row has the person's first workspace. */
export const activeWorkspace = pgTable("auth_active_workspace", {
  sessionId: text("session_id")
    .primaryKey()
    .references(() => session.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id")
    .notNull()
    .references(() => workspace.id, { onDelete: "cascade" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
