import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { rooms, speakers } from "../db/schema.ts";
import { checkSessionTimes } from "../shared/sessions.ts";
import { badRequest, notFound } from "./errors.ts";
import type { SessionRow } from "./data.ts";

// The time and place a session would take. id is null for a session not yet saved.
export interface Slot {
  id: string | null;
  roomId: string;
  speakerIds: string[];
  startsAt: Date;
  endsAt: Date;
}

export function assertTimes(startsAt: Date, endsAt: Date): void {
  const problem = checkSessionTimes(startsAt, endsAt);
  if (problem) throw badRequest(problem);
}

export async function assertRefs(db: Db, roomId: string, speakerIds: string[]): Promise<void> {
  const [room] = await db.select().from(rooms).where(eq(rooms.id, roomId));
  if (!room) throw badRequest(`roomId: no room has the id ${roomId}`);
  const known = new Set((await db.select().from(speakers)).map((s) => s.id));
  const missing = speakerIds.find((id) => !known.has(id));
  if (missing !== undefined) throw badRequest(`speakerIds: no speaker has the id ${missing}`);
}

export async function requireSpeaker(db: Db, id: string): Promise<void> {
  const [speaker] = await db.select().from(speakers).where(eq(speakers.id, id));
  if (!speaker) throw notFound("speaker not found");
}

function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

// Returns the reason the slot cannot be used, or null. Cancelled sessions and the
// session itself are ignored. Touching sessions (one ends as the next starts) are fine.
export function findClash(all: SessionRow[], slot: Slot): string | null {
  for (const other of all) {
    if (other.id === slot.id || other.status === "cancelled") continue;
    if (!overlaps(other.startsAt, other.endsAt, slot.startsAt, slot.endsAt)) continue;
    if (other.roomId === slot.roomId) {
      return `the room is already booked at that time by "${other.title}"`;
    }
    if (slot.speakerIds.some((id) => other.speakerIds.includes(id))) {
      return `a speaker is already in "${other.title}" at that time`;
    }
  }
  return null;
}
