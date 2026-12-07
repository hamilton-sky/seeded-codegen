// Hand-written rules for Speaker: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { and, count, eq, ne } from "drizzle-orm";
import { sessions, sessions_speakers } from "../db/session-schema.ts";
import type { Speaker } from "../db/speaker-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on DELETE /speakers/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 *
 * The speaker leaves their sessions (the links cascade), unless a session that is not cancelled would be left
 * with no speaker at all: then the delete is refused.
 */
export async function beforeDelete(row: Speaker, ctx: HookContext): Promise<void> {
  const live = await ctx.db
    .select({ id: sessions.id })
    .from(sessions)
    .innerJoin(sessions_speakers, eq(sessions_speakers.SessionId, sessions.id))
    .where(and(eq(sessions_speakers.SpeakerId, row.id), ne(sessions.status, "cancelled")));
  for (const s of live) {
    const rows = await ctx.db
      .select({ n: count() })
      .from(sessions_speakers)
      .where(eq(sessions_speakers.SessionId, s.id));
    const n = Number(rows[0]?.n ?? 0);
    if (n <= 1) {
      throw new HttpError(409, "This speaker is the only speaker of a session that isn't cancelled: add another speaker to it first");
    }
  }
}
