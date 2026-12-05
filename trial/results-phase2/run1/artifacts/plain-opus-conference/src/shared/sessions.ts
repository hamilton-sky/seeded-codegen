import { z } from "zod";
import { optionalText, unique } from "./common.ts";

export const LEVELS = ["intro", "intermediate", "advanced"] as const;
export const TRACKS = ["ai", "web", "data", "security", "design"] as const;
export const STATUSES = ["draft", "published", "cancelled"] as const;
export const MOVES = ["publish", "cancel", "reopen"] as const;

export type Level = (typeof LEVELS)[number];
export type Track = (typeof TRACKS)[number];
export type Status = (typeof STATUSES)[number];

export const MIN_MINUTES = 15;
export const MAX_MINUTES = 180;

export const dateTime = z.iso.datetime({
  offset: true,
  error: "must be a date-time with a zone, like 2031-09-15T09:30:00Z",
});

export const sessionFields = {
  title: z
    .string({ error: "is required" })
    .trim()
    .min(5, "must be at least 5 characters")
    .max(150, "must be at most 150 characters"),
  abstract: optionalText(5000),
  roomId: z.string({ error: "is required" }).min(1, "is required"),
  startsAt: z.string({ error: "is required" }).pipe(dateTime),
  endsAt: z.string({ error: "is required" }).pipe(dateTime),
  level: z.enum(LEVELS, { error: "must be one of intro, intermediate, advanced" }),
  tracks: z
    .array(z.enum(TRACKS, { error: `must be one of ${TRACKS.join(", ")}` }), { error: "must be a list of tracks" })
    .transform((a) => unique(a))
    .refine((a) => a.length >= 1 && a.length <= 3, "must have one to three tracks"),
  speakerIds: z
    .array(z.string().min(1, "must be a speaker id"), { error: "must be a list of speaker ids" })
    .transform((a) => unique(a))
    .refine((a) => a.length >= 1 && a.length <= 4, "must have one to four speakers"),
};

/** Checks the start/end pair. Returns an error message or null. */
export function timeProblem(startsAt: string, endsAt: string): string | null {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  if (end <= start) return "must be after the start";
  const minutes = (end - start) / 60000;
  if (minutes < MIN_MINUTES) return `the session must last at least ${MIN_MINUTES} minutes`;
  if (minutes > MAX_MINUTES) return "the session must last at most 3 hours";
  return null;
}

export const sessionCreateSchema = z.object(sessionFields).superRefine((v, ctx) => {
  const problem = timeProblem(v.startsAt, v.endsAt);
  if (problem) ctx.addIssue({ code: "custom", path: ["endsAt"], message: problem });
});

export const sessionUpdateSchema = z.object(sessionFields).partial();

export type SessionInput = z.infer<typeof sessionCreateSchema>;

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
