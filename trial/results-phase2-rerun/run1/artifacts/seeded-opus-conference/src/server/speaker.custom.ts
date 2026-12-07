// Hand-written rules for Speaker: the hooks the generated router calls.
import { sql } from "drizzle-orm";
import type { Speaker } from "../db/speaker-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Removing a speaker takes them off their sessions (the link rows cascade), unless that would leave a session that
 * isn't cancelled with no speaker at all.
 */
export async function beforeDelete(row: Speaker, ctx: HookContext): Promise<void> {
  const r = (await ctx.db.execute(sql`SELECT s.title FROM sessions_speakers ss
    JOIN sessions s ON s.id = ss._session_id
    WHERE ss._speaker_id = ${row.id} AND s.status <> 'cancelled'
      AND (SELECT count(*) FROM sessions_speakers o WHERE o._session_id = s.id) = 1
    LIMIT 1`)) as unknown as { rows: Record<string, unknown>[] };
  const rows = r.rows ?? [];
  if (rows.length > 0) {
    throw new HttpError(409, `${row.fullName} is the only speaker of "${String(rows[0].title)}"; add another speaker or cancel it first`);
  }
}
