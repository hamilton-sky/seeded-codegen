// Workspaces: the one place a row is tied to a workspace, and the routes that create, list, switch and fill them.
// Copied as is into a generated app (src/server/workspaces.ts) only when the spec says `auth.workspaces`.
//
// Every generated query on a resource goes through scoped(): no router writes a bare `.where(eq(table.id, ...))`, so
// a route cannot forget the filter (test/workspace-scope.test.ts reads the routers and fails if one does). A row in
// another workspace is therefore a 404, exactly as a missing one, so rows cannot be told apart by trying ids.
import { and, asc, eq, type SQL } from "drizzle-orm";
import type { AnyPgColumn, AnyPgTable } from "drizzle-orm/pg-core";
import express, { type Response } from "express";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { user as userTable } from "../db/auth-schema.ts";
import { activeWorkspace, membership, workspace } from "../db/workspace-schema.ts";
import { HttpError, validate } from "./http.ts";
import { userOf, type User } from "./auth.ts";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** A table whose rows belong to a workspace. */
export type ScopedTable = AnyPgTable & { workspaceId: AnyPgColumn };

/**
 * The condition that selects rows of `table` in workspace `ws`, and `conds` besides. Every query on a resource's rows
 * is `.where(scoped(table, ws, ...))`.
 */
export function scoped(table: { workspaceId: AnyPgColumn }, ws: string, ...conds: (SQL | undefined)[]): SQL {
  return and(eq(table.workspaceId, ws), ...conds)!;
}

/**
 * The one query that is not in a workspace: a scheduled job looking for rows to move in every workspace. Each row it
 * finds is then worked on in its own workspace, through scoped().
 */
export function everyWorkspace(...conds: (SQL | undefined)[]): SQL | undefined {
  return and(...conds);
}

/** The open workspace of the caller: 401 without a user, 403 for a user who is in no workspace. */
export function workspaceOf(res: Response): string {
  const user = userOf(res);
  if (user === null) throw new HttpError(401, "sign in first: this needs a user");
  if (!user.workspaceId) throw new HttpError(403, "you are not in a workspace: create one or ask to be added to one");
  return user.workspaceId;
}

/**
 * A reference to a row of another workspace is as good as one to no row: each `id` that is set must be a row of `table`
 * in `ws`, else 400 with `message` about `field`. (The database's foreign key alone would accept another workspace's row.)
 */
export async function assertRefs(
  q: Db | Tx,
  ws: string,
  refs: { table: ScopedTable & { id: AnyPgColumn }; id: unknown; field: string; message: string }[],
): Promise<void> {
  for (const r of refs) {
    if (r.id === undefined) continue;
    const found = typeof r.id === "string" ? await q.select({ id: r.table.id }).from(r.table).where(scoped(r.table, ws, eq(r.table.id, r.id))).limit(1) : [];
    if (found.length === 0) throw new HttpError(400, r.message, r.field);
  }
}

export type WorkspaceOptions = { roles: readonly string[]; defaultRole?: string };

/** What sign-in (login.ts) asks of workspaces. */
export type Workspaces = {
  /** A session was created: open the person's first workspace, making them one of their own when they have none. */
  sessionCreated(userId: string, sessionId: string): Promise<void>;
  /** The workspace the session has open and the person's role in it; null when they are in none. */
  resolve(userId: string, sessionId: string): Promise<{ workspaceId: string; role: string | null } | null>;
  /** Test sign-in only: put `userId` in workspace `workspaceId` (made if new) with `role`. */
  testJoin(userId: string, workspaceId: string, role: string | null): Promise<void>;
  /** Opens `workspaceId` for the session. */
  activate(sessionId: string, workspaceId: string): Promise<void>;
  /** The routes under /api/workspaces. */
  router(): express.Router;
};

const nameSchema = z.object({ name: z.string().trim().min(1, "Enter a name").max(60, "A name is at most 60 characters") });
const switchSchema = z.object({ workspaceId: z.string().min(1, "Choose a workspace") });
const inviteSchema = z.object({ email: z.string().trim().min(1, "Enter an email"), role: z.string().nullish() });

export function createWorkspaces(db: Db, options: WorkspaceOptions): Workspaces {
  const roleOf = (role: string | null | undefined): string | null => (role !== null && role !== undefined && options.roles.includes(role) ? role : null);

  async function activate(sessionId: string, workspaceId: string): Promise<void> {
    await db
      .insert(activeWorkspace)
      .values({ sessionId, workspaceId })
      .onConflictDoUpdate({ target: activeWorkspace.sessionId, set: { workspaceId, updatedAt: new Date() } });
  }

  async function firstOf(userId: string): Promise<{ workspaceId: string; role: string | null } | null> {
    const [first] = await db
      .select({ workspaceId: membership.workspaceId, role: membership.role })
      .from(membership)
      .where(eq(membership.userId, userId))
      .orderBy(asc(membership.createdAt), asc(membership.id))
      .limit(1);
    return first === undefined ? null : { workspaceId: first.workspaceId, role: roleOf(first.role) };
  }

  /** A workspace of the person's own, with them its admin. */
  async function createFor(userId: string, name: string): Promise<{ id: string; name: string }> {
    return db.transaction(async (tx) => {
      const [made] = await tx.insert(workspace).values({ name, createdBy: userId }).returning();
      await tx.insert(membership).values({ userId, workspaceId: made!.id, role: "admin" });
      return { id: made!.id, name: made!.name };
    });
  }

  const support: Workspaces = {
    activate,
    async sessionCreated(userId, sessionId) {
      let first = await firstOf(userId);
      if (first === null) {
        const [who] = await db.select({ name: userTable.name }).from(userTable).where(eq(userTable.id, userId));
        const made = await createFor(userId, `${(who?.name ?? "My").trim().slice(0, 40) || "My"}'s workspace`);
        first = { workspaceId: made.id, role: "admin" };
      }
      await activate(sessionId, first.workspaceId);
    },
    async resolve(userId, sessionId) {
      const [open] = await db
        .select({ workspaceId: membership.workspaceId, role: membership.role })
        .from(activeWorkspace)
        .innerJoin(membership, and(eq(membership.workspaceId, activeWorkspace.workspaceId), eq(membership.userId, userId)))
        .where(eq(activeWorkspace.sessionId, sessionId));
      if (open !== undefined) return { workspaceId: open.workspaceId, role: roleOf(open.role) };
      // Taken out of the workspace they had open: the first they are still in.
      const first = await firstOf(userId);
      if (first !== null) await activate(sessionId, first.workspaceId);
      return first;
    },
    async testJoin(userId, workspaceId, role) {
      await db.insert(workspace).values({ id: workspaceId, name: workspaceId, createdBy: userId }).onConflictDoNothing();
      await db
        .insert(membership)
        .values({ userId, workspaceId, role })
        .onConflictDoUpdate({ target: [membership.userId, membership.workspaceId], set: { role } });
    },
    router() {
      const router = express.Router();
      const who = (res: Response): User => {
        const user = userOf(res);
        if (user === null) throw new HttpError(401, "sign in first: this needs a user");
        return user;
      };
      const sessionOf = (user: User): string => {
        if (user.sessionId === undefined) throw new HttpError(401, "sign in first: this needs a session");
        return user.sessionId;
      };

      router.get("/", async (_req, res) => {
        const user = who(res);
        const items = await db
          .select({ id: workspace.id, name: workspace.name, role: membership.role })
          .from(membership)
          .innerJoin(workspace, eq(workspace.id, membership.workspaceId))
          .where(eq(membership.userId, user.id))
          .orderBy(asc(membership.createdAt), asc(membership.id));
        res.json({ active: user.workspaceId ?? null, items: items.map((w) => ({ ...w, role: roleOf(w.role) })) });
      });

      router.post("/", async (req, res) => {
        const user = who(res);
        const { name } = validate(nameSchema, req.body);
        const made = await createFor(user.id, name);
        await activate(sessionOf(user), made.id);
        res.status(201).json({ ...made, role: "admin" });
      });

      router.post("/switch", async (req, res) => {
        const user = who(res);
        const { workspaceId } = validate(switchSchema, req.body);
        const [mine] = await db
          .select({ id: workspace.id, name: workspace.name, role: membership.role })
          .from(membership)
          .innerJoin(workspace, eq(workspace.id, membership.workspaceId))
          .where(and(eq(membership.userId, user.id), eq(membership.workspaceId, workspaceId)));
        if (mine === undefined) throw new HttpError(404, "workspace not found");
        await activate(sessionOf(user), mine.id);
        res.json({ ...mine, role: roleOf(mine.role) });
      });

      router.get("/members", async (_req, res) => {
        const ws = workspaceOf(res);
        const items = await db
          .select({ userId: membership.userId, name: userTable.name, email: userTable.email, role: membership.role })
          .from(membership)
          .innerJoin(userTable, eq(userTable.id, membership.userId))
          .where(eq(membership.workspaceId, ws))
          .orderBy(asc(membership.createdAt), asc(membership.id));
        res.json(items.map((m) => ({ ...m, role: roleOf(m.role) })));
      });

      router.post("/members", async (req, res) => {
        const ws = workspaceOf(res);
        const user = who(res);
        if (user.role !== "admin") throw new HttpError(403, "only a workspace admin can add people");
        const body = validate(inviteSchema, req.body);
        const role = body.role === undefined || body.role === null ? (options.defaultRole ?? null) : body.role === "" ? null : body.role;
        if (role !== null && !options.roles.includes(role)) throw new HttpError(400, `role must be one of: ${options.roles.join(", ") || "(no roles)"}`, "role");
        const [person] = await db.select({ id: userTable.id }).from(userTable).where(eq(userTable.email, body.email.toLowerCase()));
        if (person === undefined) throw new HttpError(404, `nobody has an account with the email ${body.email} yet: they need to sign up first`, "email");
        const [existing] = await db.select({ id: membership.id }).from(membership).where(and(eq(membership.userId, person.id), eq(membership.workspaceId, ws)));
        if (existing === undefined) await db.insert(membership).values({ userId: person.id, workspaceId: ws, role });
        else await db.update(membership).set({ role }).where(eq(membership.id, existing.id));
        res.status(existing === undefined ? 201 : 200).json({ userId: person.id, email: body.email.toLowerCase(), role });
      });

      return router;
    },
  };
  return support;
}
