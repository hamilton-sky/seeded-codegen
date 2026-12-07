// Hand-written rules for Speaker: the hooks the generated router calls and the handlers of its custom actions.
import { and, eq, ne } from "drizzle-orm";
import { sessions, sessions_speakers } from "../db/session-schema.ts";
import type { Speaker } from "../db/speaker-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on DELETE /speakers/:id before the delete. A speaker may leave the conference only if none of their live
 * sessions would be left with no speaker. Their links are removed by the database's cascade.
 */
export async function beforeDelete(row: Speaker, ctx: HookContext): Promise<void> {
  const linked = await ctx.db
    .select({ id: sessions.id, title: sessions.title })
    .from(sessions)
    .innerJoin(sessions_speakers, eq(sessions_speakers.SessionId, sessions.id))
    .where(and(eq(sessions_speakers.SpeakerId, row.id), ne(sessions.status, "cancelled")));
  for (const s of linked) {
    const others = await ctx.db
      .select({ id: sessions_speakers.SpeakerId })
      .from(sessions_speakers)
      .where(eq(sessions_speakers.SessionId, s.id));
    if (others.length <= 1) {
      throw new HttpError(409, `${s.title} would be left with no speaker: add another speaker to it first`);
    }
  }
}
