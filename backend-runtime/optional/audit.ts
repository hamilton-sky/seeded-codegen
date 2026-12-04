// The audit log's writer and its one route. `audit()` records one change inside the transaction that makes it, so a
// change that is undone leaves no entry and one that commits is never missing; `GET /audit` reads the log, for the
// roles the spec names. There is no route that updates or deletes an entry, and the database refuses both
// (AUDIT_GUARD_SQL in src/db/audit-schema.ts). Copied as is into a generated app (src/server/audit.ts) only when the
// spec says `audit`.
import { and, desc, eq } from "drizzle-orm";
import express from "express";
import type { Db } from "../db/client.ts";
import { codegenAuditLog as log } from "../db/audit-schema.ts";
import { HttpError } from "./http.ts";
import { pageParams } from "./list.ts";
import type { User } from "./auth.ts";
import { userOf } from "./auth.ts";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Row = Record<string, unknown>;

/** Who did it: a user, `system` (a job) or nobody (an app whose rules let anyone write). */
export type Actor = { id: string | null; role: string | null; workspaceId: string | null };

/** The actor of a signed-in caller (null: nobody). */
export const actorOf = (user: User | null): Actor => ({ id: user?.id ?? null, role: user?.role ?? null, workspaceId: user?.workspaceId ?? null });

/** The actor of a scheduled job, working in `workspaceId`. */
export const systemActor = (workspaceId: string | null = null): Actor => ({ id: "system", role: null, workspaceId });

/** The names of the keys whose values differ between two rows, in order. */
function differing(before: Row | null, after: Row | null): string[] {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  return keys.filter((k) => JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null));
}

export type Change = {
  /** The resource's name, e.g. "Order". */
  resource: string;
  /** create, update, delete, or the name of a transition, action or counter. */
  action: string;
  before: Row | null;
  after: Row | null;
};

/**
 * Appends one entry through `q`, the transaction of the change. A change that touched nothing (before and after the
 * same) is not an entry. An update, transition, action or counter keeps only the fields that changed; a create and a
 * delete keep the whole row.
 */
export async function audit(q: Db | Tx, actor: Actor, change: Change): Promise<void> {
  const row = change.after ?? change.before;
  if (row === null || typeof row.id !== "string") throw new Error("audit: the change has no row");
  const changed = differing(change.before, change.after);
  const whole = change.before === null || change.after === null;
  if (!whole && changed.length === 0) return;
  const pick = (r: Row | null): Row | null => (r === null ? null : whole ? r : Object.fromEntries(changed.map((k) => [k, r[k] ?? null])));
  await q.insert(log).values({
    actorId: actor.id,
    actorRole: actor.role,
    workspaceId: typeof row.workspaceId === "string" ? row.workspaceId : actor.workspaceId,
    resource: change.resource,
    rowId: row.id,
    action: change.action,
    changed,
    before: pick(change.before),
    after: pick(change.after),
  });
}

/** A query value that must be one short text. */
function one(query: Record<string, unknown>, key: string): string | undefined {
  const raw = Object.hasOwn(query, key) ? query[key] : undefined;
  if (raw === undefined) return undefined;
  if (typeof raw !== "string" || raw.length > 200 || raw.includes("\0")) throw new HttpError(400, `${key} must be one short text`);
  return raw;
}

/**
 * GET /audit?resource=&id=&user=&action=&limit=&offset= : newest first, as { items, total }. Only a user whose role is
 * one of `readers` (401 without a user, 403 for another role). With workspaces, only the open workspace's entries.
 */
export function auditRouter(db: Db, options: { readers: readonly string[]; workspaces: boolean }): express.Router {
  const router = express.Router();
  router.get("/", async (req, res) => {
    const user = userOf(res);
    if (user === null) throw new HttpError(401, "sign in first: this needs a user");
    if (user.role === null || !options.readers.includes(user.role)) throw new HttpError(403, "you are not allowed to read the audit log");
    const workspace = options.workspaces ? (user.workspaceId ?? undefined) : undefined;
    if (options.workspaces && workspace === undefined) throw new HttpError(403, "you are not in a workspace: create one or ask to be added to one");
    const resource = one(req.query, "resource");
    const id = one(req.query, "id");
    const actor = one(req.query, "user");
    const action = one(req.query, "action");
    const where = and(
      workspace === undefined ? undefined : eq(log.workspaceId, workspace),
      resource === undefined ? undefined : eq(log.resource, resource),
      id === undefined ? undefined : eq(log.rowId, id),
      actor === undefined ? undefined : eq(log.actorId, actor),
      action === undefined ? undefined : eq(log.action, action),
    );
    const { limit, offset } = pageParams(req.query, 50, 200);
    const items = await db.select().from(log).where(where).orderBy(desc(log.seq)).limit(limit).offset(offset);
    res.json({ items, total: await db.$count(log, where) });
  });
  return router;
}
