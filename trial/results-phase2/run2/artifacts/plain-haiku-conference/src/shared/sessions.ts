import { z } from "zod";
import { LEVELS, TRACKS, uniqueOf, zonedDateTime } from "./common.ts";

export const MIN_SESSION_MINUTES = 15;
export const MAX_SESSION_MINUTES = 180;

// Returns the problem with a session's times, or null when they are fine.
export function checkSessionTimes(startsAt: Date, endsAt: Date): string | null {
  const minutes = (endsAt.getTime() - startsAt.getTime()) / 60000;
  if (!(minutes > 0)) return "endsAt must be after startsAt";
  if (minutes < MIN_SESSION_MINUTES || minutes > MAX_SESSION_MINUTES) {
    return "a session must last from 15 minutes to 3 hours";
  }
  return null;
}

const sessionFields = {
  title: z
    .string()
    .min(5, "title must be 5 to 150 characters")
    .max(150, "title must be 5 to 150 characters"),
  abstract: z.string().max(5000, "abstract must be at most 5000 characters").nullish(),
  roomId: z.string().min(1, "roomId is required"),
  startsAt: zonedDateTime,
  endsAt: zonedDateTime,
  level: z.enum(LEVELS),
  tracks: z
    .array(z.enum(TRACKS))
    .transform((t) => uniqueOf(t))
    .refine((t) => t.length >= 1 && t.length <= 3, "tracks must name one to three tracks"),
  speakerIds: z
    .array(z.string().min(1))
    .transform((s) => uniqueOf(s))
    .refine((s) => s.length >= 1 && s.length <= 4, "speakerIds must name one to four speakers"),
};

export const sessionCreateSchema = z.object(sessionFields).superRefine((v, ctx) => {
  const problem = checkSessionTimes(new Date(v.startsAt), new Date(v.endsAt));
  if (problem) ctx.addIssue({ code: "custom", message: problem, path: ["endsAt"] });
});

export const sessionUpdateSchema = z.object(sessionFields).partial();

export type SessionCreateInput = z.infer<typeof sessionCreateSchema>;
