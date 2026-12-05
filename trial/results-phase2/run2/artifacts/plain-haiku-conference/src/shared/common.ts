import { z } from "zod";

export const TRACKS = ["ai", "web", "data", "security", "design"] as const;
export const LEVELS = ["intro", "intermediate", "advanced"] as const;
export const STATUSES = ["draft", "published", "cancelled"] as const;

export type Track = (typeof TRACKS)[number];
export type Level = (typeof LEVELS)[number];
export type SessionStatus = (typeof STATUSES)[number];

// A date-time that must carry a zone: "Z" or an offset such as "+01:00".
export const zonedDateTime = z.iso.datetime({
  offset: true,
  message: "must be a date and time with a zone, such as 2031-09-15T09:30:00Z",
});

export function uniqueOf<T>(items: T[]): T[] {
  return [...new Set(items)];
}
