import { z } from "zod";
import { blankToNull, unique } from "./common.ts";

export const TRACKS = ["ai", "web", "data", "security", "design"] as const;
export const LEVELS = ["intro", "intermediate", "advanced"] as const;
export const STATUSES = ["draft", "published", "cancelled"] as const;
export type Track = (typeof TRACKS)[number];
export type Level = (typeof LEVELS)[number];
export type Status = (typeof STATUSES)[number];

export const MIN_MINUTES = 15;
export const MAX_MINUTES = 180;
export const MAX_SPEAKERS = 4;

export const sessionTitle = z
  .string({ error: "Title is required" })
  .trim()
  .min(5, "Title must be 5 to 150 characters")
  .max(150, "Title must be 5 to 150 characters");

export const sessionAbstract = z.preprocess(
  blankToNull,
  z.string({ error: "Abstract must be text" }).max(5000, "Abstract must be at most 5000 characters").nullable(),
);

export const sessionRoomId = z.string({ error: "Room is required" }).trim().min(1, "Room is required");

/** A date-time that names its zone (Z or ±hh:mm). */
export const zonedDateTime = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .pipe(
      z.iso.datetime({
        offset: true,
        local: false,
        error: `${label} must be a date-time with a zone, like 2031-09-15T09:30:00Z`,
      }),
    );

export const sessionLevel = z.enum(LEVELS, { error: "Level must be intro, intermediate or advanced" });

export const sessionTracks = z
  .array(z.enum(TRACKS, { error: `Each track must be one of ${TRACKS.join(", ")}` }), {
    error: "Tracks must be a list of tracks",
  })
  .transform((tracks) => unique(tracks))
  .refine((tracks) => tracks.length >= 1 && tracks.length <= 3, "Pick one to three tracks");

export const sessionSpeakerIds = z
  .array(z.string({ error: "Each speaker must be a speaker id" }).min(1, "Each speaker must be a speaker id"), {
    error: "Speakers must be a list of speaker ids",
  })
  .transform((ids) => unique(ids))
  .refine((ids) => ids.length >= 1 && ids.length <= MAX_SPEAKERS, "Pick one to four speakers");

/** Checks that a session ends after it starts and lasts 15 minutes to 3 hours. Returns a message, or null. */
export function checkTimes(startsAt: Date | string, endsAt: Date | string): string | null {
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return "Starts at and ends at must be valid date-times";
  if (end <= start) return "A session must end after it starts";
  const minutes = (end - start) / 60000;
  if (minutes < MIN_MINUTES) return "A session must last at least 15 minutes";
  if (minutes > MAX_MINUTES) return "A session must last at most 3 hours";
  return null;
}

const sessionFields = {
  title: sessionTitle,
  abstract: sessionAbstract.optional(),
  roomId: sessionRoomId,
  startsAt: zonedDateTime("Starts at"),
  endsAt: zonedDateTime("Ends at"),
  level: sessionLevel,
  tracks: sessionTracks,
  speakerIds: sessionSpeakerIds,
};

export const sessionCreateSchema = z.object(sessionFields).superRefine((value, ctx) => {
  const message = checkTimes(value.startsAt, value.endsAt);
  if (message) ctx.addIssue({ code: "custom", path: ["endsAt"], message });
});

export const sessionPatchSchema = z.object({
  title: sessionFields.title.optional(),
  abstract: sessionFields.abstract,
  roomId: sessionFields.roomId.optional(),
  startsAt: sessionFields.startsAt.optional(),
  endsAt: sessionFields.endsAt.optional(),
  level: sessionFields.level.optional(),
  tracks: sessionFields.tracks.optional(),
  speakerIds: sessionFields.speakerIds.optional(),
});

export type SessionInput = z.infer<typeof sessionCreateSchema>;
export type SessionPatch = z.infer<typeof sessionPatchSchema>;

export interface Session {
  id: string;
  title: string;
  abstract: string | null;
  roomId: string;
  startsAt: string;
  endsAt: string;
  level: Level;
  tracks: Track[];
  speakerIds: string[];
  status: Status;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export const SESSION_MOVES = ["publish", "cancel", "reopen"] as const;
export type SessionMove = (typeof SESSION_MOVES)[number];
