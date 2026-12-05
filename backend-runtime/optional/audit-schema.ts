// The audit log: one row per create, update, delete, transition, action or counter of an audited resource, written in
// the same transaction as the change. Append-only: AUDIT_GUARD_SQL makes the database refuse UPDATE and DELETE on it.
// Copied as is into a generated app (src/db/audit-schema.ts) only when the spec says `audit`.
import { bigserial, index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { id } from "./columns.ts";

export const codegenAuditLog = pgTable(
  "codegen_audit_log",
  {
    id: id(),
    /** Insertion order (the clock alone cannot order two entries of one request). */
    seq: bigserial("seq", { mode: "number" }).notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
    /** The user who did it; "system" for a job; null when nobody was signed in. */
    actorId: text("actor_id"),
    /** Their role at that moment (in the open workspace, when the app has workspaces). */
    actorRole: text("actor_role"),
    workspaceId: text("workspace_id"),
    /** The resource's name, e.g. "Order". */
    resource: text("resource").notNull(),
    rowId: text("row_id").notNull(),
    /** create, update, delete, or the name of the transition, action or counter. */
    action: text("action").notNull(),
    /** The names of the fields that differ between before and after. */
    changed: jsonb("changed").$type<string[]>().notNull(),
    /** The row before (every field on delete; only the changed fields on an update; null on create). */
    before: jsonb("before").$type<Record<string, unknown> | null>(),
    /** The row after (every field on create; only the changed fields on an update; null on delete). */
    after: jsonb("after").$type<Record<string, unknown> | null>(),
  },
  (t) => [index("codegen_audit_log_row").on(t.resource, t.rowId), index("codegen_audit_log_seq").on(t.seq)],
);

export type AuditEntry = typeof codegenAuditLog.$inferSelect;

/**
 * Run after the migrations (src/db/client.ts): a trigger that refuses every UPDATE and DELETE of an audit row, so no
 * route, hook or script that uses the app's database connection can change history. Safe to run on every start.
 */
export const AUDIT_GUARD_SQL = `
CREATE OR REPLACE FUNCTION codegen_audit_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'the audit log is append-only: % of an audit row is refused', TG_OP USING ERRCODE = '42501';
END
$$;
DROP TRIGGER IF EXISTS codegen_audit_log_append_only ON codegen_audit_log;
CREATE TRIGGER codegen_audit_log_append_only BEFORE UPDATE OR DELETE ON codegen_audit_log FOR EACH ROW EXECUTE FUNCTION codegen_audit_log_append_only();
`;
