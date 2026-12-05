import { z } from "zod";

export const LEVELS = ["intro", "intermediate", "advanced"] as const;
export const TRACKS = ["ai", "web", "data", "security", "design"] as const;
export const STATUSES = ["draft", "published", "cancelled"] as const;

export type Level = (typeof LEVELS)[number];
export type Track = (typeof TRACKS)[number];
export type Status = (typeof STATUSES)[number];

export const MIN_MINUTES = 15;
export const MAX_MINUTES = 180;
export const MAX_SPEAKERS = 4;

export function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

const dateTime = (label: string) =>
  z.iso.datetime({
    offset: true,
    error: `${label} must be a date-time with a zone, like 2031-09-15T09:30:00Z`,
  });

/** Checks a session's times; returns a message, or null when they are fine. */
export function checkTimes(startsAt: Date, endsAt: Date): string | null {
  const s = startsAt.getTime();
  const e = endsAt.getTime();
  if (Number.isNaN(s)) return "Starts at is not a valid date-time";
  if (Number.isNaN(e)) return "Ends at is not a valid date-time";
  if (e <= s) return "Ends at must be after starts at";
  const minutes = (e - s) / 60000;
  if (minutes < MIN_MINUTES) return `A session lasts at least ${MIN_MINUTES} minutes`;
  if (minutes > MAX_MINUTES) return "A session lasts at most 3 hours";
  return null;
}

export const sessionCreateSchema = z.object({
  title: z
    .string({ error: "Title is required" })
    .trim()
    .min(5, "Title must be at least 5 characters")
    .max(150, "Title must be at most 150 characters"),
  abstract: z.string().max(5000, "Abstract must be at most 5000 characters").nullish(),
  roomId: z.string({ error: "Room is required" }).min(1, "Room is required"),
  startsAt: dateTime("Starts at"),
  endsAt: dateTime("Ends at"),
  level: z.enum(LEVELS, { error: "Level must be intro, intermediate or advanced" }),
  tracks: z
    .array(z.enum(TRACKS, { error: "Tracks must be ai, web, data, security or design" }), {
      error: "Tracks must be a list",
    })
    .refine((a) => {
      const n = new Set(a).size;
      return n >= 1 && n <= 3;
    }, "Pick one to three tracks"),
  speakerIds: z
    .array(z.string().min(1, "Speaker ids must not be empty"), { error: "Speakers must be a list" })
    .refine((a) => {
      const n = new Set(a).size;
      return n >= 1 && n <= MAX_SPEAKERS;
    }, "A session has one to four speakers"),
});

export const sessionPatchSchema = sessionCreateSchema.partial();

export type SessionInput = z.infer<typeof sessionCreateSchema>;

export type Session = {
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
};

export type Page<T> = { items: T[]; total: number };
