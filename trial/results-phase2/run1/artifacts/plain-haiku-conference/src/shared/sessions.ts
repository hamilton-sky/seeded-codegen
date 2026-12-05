import { z } from "zod";
import { LEVELS, TRACKS } from "./constants.ts";

const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/i;

/** True for an ISO date-time that carries a zone (Z or an offset). */
export function isZonedDateTime(value: string): boolean {
  return ZONED.test(value) && !Number.isNaN(Date.parse(value));
}

const zonedDateTime = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .refine(isZonedDateTime, {
      message: `${label} must be a date and time with a zone, like 2031-09-15T09:30:00Z`,
    });

const unique = <T,>(items: T[]): T[] => [...new Set(items)];

export const sessionShape = {
  title: z
    .string({ error: "Title is required" })
    .min(5, "Title must be 5 to 150 characters")
    .max(150, "Title must be 5 to 150 characters"),
  abstract: z.string({ error: "Abstract must be text" }).max(5000, "Abstract must be at most 5000 characters").nullish(),
  roomId: z.string({ error: "Room is required" }).min(1, "Room is required"),
  startsAt: zonedDateTime("Starts at"),
  endsAt: zonedDateTime("Ends at"),
  level: z.enum(LEVELS, { error: "Level must be intro, intermediate or advanced" }),
  tracks: z
    .array(z.enum(TRACKS, { error: "Unknown track" }), { error: "Pick one to three tracks" })
    .transform(unique),
  speakerIds: z
    .array(z.string({ error: "Unknown speaker" }), { error: "Pick one to four speakers" })
    .transform(unique),
};

/** A whole session: counts, lengths and time order. Used for create and for a merged PATCH. */
export const sessionCreate = z.object(sessionShape).superRefine((s, ctx) => {
  if (s.tracks.length < 1 || s.tracks.length > 3) {
    ctx.addIssue({ code: "custom", path: ["tracks"], message: "Pick one to three tracks" });
  }
  if (s.speakerIds.length < 1 || s.speakerIds.length > 4) {
    ctx.addIssue({ code: "custom", path: ["speakerIds"], message: "Pick one to four speakers" });
  }
  const start = Date.parse(s.startsAt);
  const end = Date.parse(s.endsAt);
  if (Number.isNaN(start) || Number.isNaN(end)) return;
  if (end <= start) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "Ends at must be after starts at" });
    return;
  }
  const minutes = (end - start) / 60000;
  if (minutes < 15 || minutes > 180) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "A session lasts from 15 minutes to 3 hours" });
  }
});

/** A PATCH body: every field optional. The server merges it and checks the result with sessionCreate. */
export const sessionPatch = z.object(sessionShape).partial();

export type SessionInput = z.infer<typeof sessionCreate>;
