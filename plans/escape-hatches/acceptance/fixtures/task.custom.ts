// Acceptance fixture for the escape-hatches tests: the actions of Task (the desk spec, --ui desk).
// mark-done sets done; reopen refuses an open task with 409; slow-touch answers the row after 2 seconds,
// so the UI's pending state can be seen.
import { eq } from "drizzle-orm";
import * as schema from "../db/schema.ts";
import { HttpError } from "./http.ts";

async function setDone(row: any, done: boolean, ctx: any): Promise<any> {
  const [updated] = await ctx.db.update(schema.tasks).set({ done }).where(eq(schema.tasks.id, row.id)).returning();
  return updated;
}

export async function markDone(row: any, _body: unknown, ctx: any): Promise<any> {
  return setDone(row, true, ctx);
}

export async function reopen(row: any, _body: unknown, ctx: any): Promise<any> {
  if (!row.done) throw new HttpError(409, `${row.title} is already open`);
  return setDone(row, false, ctx);
}

export async function slowTouch(row: any, _body: unknown, _ctx: any): Promise<any> {
  await new Promise((r) => setTimeout(r, 2000));
  return row;
}
