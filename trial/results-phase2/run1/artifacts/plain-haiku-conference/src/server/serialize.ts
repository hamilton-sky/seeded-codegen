import { ne } from "drizzle-orm";
import type { Tx } from "../db/client.ts";
import { sessions } from "../db/schema.ts";

type SpeakerRow = { id: string; fullName: string; email: string; bio: string | null; website: string | null };
type RoomRow = { id: string; name: string; capacity: number };
type SessionRow = {
  id: string;
  title: string;
  abstract: string | null;
  roomId: string;
  startsAt: Date;
  endsAt: Date;
  level: string;
  tracks: string[];
  speakerIds: string[];
  status: string;
};

export function toSpeaker(row: SpeakerRow, sessionCount: number) {
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    bio: row.bio ?? null,
    website: row.website ?? null,
    sessionCount,
  };
}

export function toRoom(row: RoomRow) {
  return { id: row.id, name: row.name, capacity: row.capacity };
}

export function toSession(row: SessionRow) {
  return {
    id: row.id,
    title: row.title,
    abstract: row.abstract ?? null,
    roomId: row.roomId,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    level: row.level,
    tracks: row.tracks,
    speakerIds: row.speakerIds,
    status: row.status,
  };
}

/** How many sessions each speaker is in, not counting cancelled ones. */
export async function sessionCounts(tx: Tx): Promise<Map<string, number>> {
  const rows = await tx
    .select({ speakerIds: sessions.speakerIds })
    .from(sessions)
    .where(ne(sessions.status, "cancelled"));
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const id of new Set(row.speakerIds)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}
