// What a generated router and the hand-written src/server/<kebab>.custom.ts share. Copied as is into a generated
// app (src/server/hooks.ts) only when some resource declares hooks or custom actions.
import type { RequestHandler } from "express";
import type { Db } from "../db/client.ts";

/** Passed to every hook and action handler. There is no transaction: a write a hook makes stands on its own. */
export type HookContext = { db: Db };

/** What a PUT or PATCH (`input`, the parsed body) or a counter request is about to change, as beforeUpdate sees it. */
export type Change<Input> =
  | { op: "update" | "replace"; input: Input }
  | { op: "counter"; action: string; delta: number };

/**
 * `POST /:id/<action>`: loads the row (the loader's 404 when there is none, and then the handler is not called),
 * calls the handler with the row, the request body and the context, and answers 200 with the row it returns.
 * An error the handler throws goes to the app's error handler: HttpError -> its status, anything else -> 500.
 */
export function actionRoute<Row>(
  load: (id: string) => Promise<Row>,
  handler: (row: Row, body: unknown, ctx: HookContext) => Promise<Row>,
  ctx: HookContext,
): RequestHandler<{ id: string }> {
  return async (req, res) => {
    const row = await load(req.params.id);
    res.json(await handler(row, req.body, ctx));
  };
}
