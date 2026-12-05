export const TRACKS = ["ai", "web", "data", "security", "design"] as const;
export const LEVELS = ["intro", "intermediate", "advanced"] as const;
export const STATUSES = ["draft", "published", "cancelled"] as const;

export type Track = (typeof TRACKS)[number];
export type Level = (typeof LEVELS)[number];
export type SessionStatus = (typeof STATUSES)[number];
