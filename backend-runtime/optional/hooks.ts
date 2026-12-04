// What a generated router and the hand-written src/server/<kebab>.custom.ts share. Copied as is into a generated
// app (src/server/hooks.ts) only when some resource declares hooks or custom actions.
import type { RequestHandler } from "express";
import type { Db } from "../db/client.ts";

/** drizzle's transaction handle on the app's database: it queries as `Db` does (select, insert, update, delete, ...). */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Passed to every hook and action handler. `db` is the transaction the hook and its write share: the router opens it
 * before the first hook and commits it after the last, so a throw anywhere in it, an after-hook included, undoes the
 * write. On PGlite (one connection) transactions run one at a time, and every other query waits for them, so a check
 * a hook makes still holds when the write runs. On a server Postgres that would need SERIALIZABLE or a lock.
 */
export type HookContext = {
  db: Tx;
  /** With `auth.workspaces`: the workspace the request is in. A hook's queries on a resource go through scoped(table, ctx.workspaceId, ...) (src/server/workspaces.ts). */
  workspaceId?: string;
};

/** What a PUT or PATCH (`input`, the parsed body) or a counter request is about to change, as beforeUpdate sees it. */
export type Change<Input> =
  | { op: "update" | "replace"; input: Input }
  | { op: "counter"; action: string; delta: number };

/**
 * `POST /:id/<action>`: in one transaction, loads the row through it (the loader's 404 when there is none, and then
 * the handler is not called) and calls the handler with the row, the request body and the context; answers 200 with
 * the row it returns once the transaction commits. An error the handler throws undoes its writes and goes to the
 * app's error handler: HttpError -> its status, anything else -> 500.
 */
export function actionRoute<Row>(
  load: (id: string, q: Tx) => Promise<Row>,
  handler: (row: Row, body: unknown, ctx: HookContext) => Promise<Row>,
  db: Db,
): RequestHandler<{ id: string }> {
  return async (req, res) => {
    const row = await db.transaction(async (tx) => handler(await load(req.params.id, tx), req.body, { db: tx }));
    res.json(row);
  };
}
