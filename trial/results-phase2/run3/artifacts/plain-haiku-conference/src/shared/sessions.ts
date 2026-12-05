import { z } from "zod";
import { LEVELS, TRACKS, unique } from "./constants.ts";

/** An ISO date-time that must carry a zone: `Z` or an offset such as `+01:00`. */
export const zonedDateTime = z
  .string({ message: "Must be a date-time with a zone" })
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/, {
    message: "Must be a date-time with a zone, such as 2031-09-15T09:30:00Z",
  })
  .refine((s) => !Number.isNaN(Date.parse(s)), { message: "Is not a valid date-time" });

export const MIN_MINUTES = 15;
export const MAX_MINUTES = 180;

/** The fields a session is created or changed with. `status` is never accepted here. */
export const sessionInput = z
  .object({
    title: z
      .string({ message: "Title is required" })
      .min(5, { message: "Title must be 5 to 150 characters" })
      .max(150, { message: "Title must be 5 to 150 characters" }),
    abstract: z.string().max(5000, { message: "Abstract is at most 5000 characters" }).nullish(),
    roomId: z.string({ message: "Room is required" }).min(1, { message: "Room is required" }),
    startsAt: zonedDateTime,
    endsAt: zonedDateTime,
    level: z.enum(LEVELS, { message: "Level must be intro, intermediate or advanced" }),
    tracks: z
      .array(z.enum(TRACKS, { message: "Unknown track" }))
      .transform((t) => unique(t))
      .pipe(z.array(z.enum(TRACKS)).min(1, { message: "Pick one to three tracks" }).max(3, { message: "Pick one to three tracks" })),
    speakerIds: z
      .array(z.string())
      .transform((s) => unique(s))
      .pipe(z.array(z.string()).min(1, { message: "A session needs one to four speakers" }).max(4, { message: "A session needs one to four speakers" })),
  })
  .superRefine((v, ctx) => {
    const start = Date.parse(v.startsAt);
    const end = Date.parse(v.endsAt);
    if (Number.isNaN(start) || Number.isNaN(end)) return;
    if (end <= start) {
      ctx.addIssue({ code: "custom", path: ["endsAt"], message: "Must end after it starts" });
      return;
    }
    const minutes = (end - start) / 60000;
    if (minutes < MIN_MINUTES || minutes > MAX_MINUTES) {
      ctx.addIssue({
        code: "custom",
        path: ["endsAt"],
        message: "A session must last from 15 minutes to 3 hours",
      });
    }
  });

export type SessionInput = z.output<typeof sessionInput>;
