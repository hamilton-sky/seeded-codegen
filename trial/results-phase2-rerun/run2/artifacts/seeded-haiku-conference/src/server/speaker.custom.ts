// Hand-written rules for Speaker: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { and, eq, ne, sql } from "drizzle-orm";
import { sessions, sessions_speakers } from "../db/session-schema.ts";
import type { Speaker } from "../db/speaker-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on DELETE /speakers/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 *
 * The speaker leaves their sessions (the join rows cascade), unless one that is not cancelled would be left with
 * no speaker at all: then the delete is refused.
 */
export async function beforeDelete(row: Speaker, ctx: HookContext): Promise<void> {
  const [stranded] = await ctx.db
    .select({ title: sessions.title })
    .from(sessions_speakers)
    .innerJoin(sessions, eq(sessions.id, sessions_speakers.SessionId))
    .where(
      and(
        eq(sessions_speakers.SpeakerId, row.id),
        ne(sessions.status, "cancelled"),
        sql`not exists (select 1 from sessions_speakers o where o."_session_id" = ${sessions.id} and o."_speaker_id" <> ${row.id})`,
      ),
    )
    .limit(1);
  if (stranded) {
    throw new HttpError(
      409,
      `${row.fullName} is the only speaker of "${stranded.title}", which is not cancelled: add another speaker to it first`,
    );
  }
}
