import type { z } from "zod";
import { LEVELS, STATUSES, TRACKS } from "../shared/constants";
import { roomInput } from "../shared/rooms";
import { sessionInput } from "../shared/sessions";
import { speakerInput } from "../shared/speakers";

export type FieldKind = "text" | "email" | "number" | "enum" | "enumMany" | "ref" | "refMany" | "readonly";

export interface Field {
  name: string;
  label: string;
  kind: FieldKind;
  options?: readonly string[];
  ref?: "speakers" | "rooms";
}

export interface Action {
  name: string;
  label: string;
  show: (row: Record<string, any>) => boolean;
}

export interface Resource {
  path: "speakers" | "rooms" | "sessions";
  title: string;
  fields: Field[];
  schema: z.ZodType;
  /** Lists come back as {items,total} and are paged. */
  paged: boolean;
  /** Query keys the list page forwards to the API as filters. */
  filterKeys?: string[];
  actions?: Action[];
}

export const SPEAKERS: Resource = {
  path: "speakers",
  title: "Speakers",
  paged: false,
  schema: speakerInput,
  fields: [
    { name: "fullName", label: "Full name", kind: "text" },
    { name: "email", label: "Email", kind: "email" },
    { name: "bio", label: "Bio", kind: "text" },
    { name: "website", label: "Website", kind: "text" },
    { name: "sessionCount", label: "Session count", kind: "readonly" },
  ],
};

export const ROOMS: Resource = {
  path: "rooms",
  title: "Rooms",
  paged: false,
  schema: roomInput,
  fields: [
    { name: "name", label: "Name", kind: "text" },
    { name: "capacity", label: "Capacity", kind: "number" },
  ],
};

export const SESSIONS: Resource = {
  path: "sessions",
  title: "Sessions",
  paged: true,
  schema: sessionInput,
  filterKeys: ["q", "roomId", "speakerIds", "tracks", "level", "status", "startsAt.gte", "startsAt.lt"],
  fields: [
    { name: "title", label: "Title", kind: "text" },
    { name: "abstract", label: "Abstract", kind: "text" },
    { name: "roomId", label: "Room", kind: "ref", ref: "rooms" },
    { name: "startsAt", label: "Starts at", kind: "text" },
    { name: "endsAt", label: "Ends at", kind: "text" },
    { name: "level", label: "Level", kind: "enum", options: LEVELS },
    { name: "tracks", label: "Tracks", kind: "enumMany", options: TRACKS },
    { name: "speakerIds", label: "Speaker", kind: "refMany", ref: "speakers" },
    { name: "status", label: "Status", kind: "readonly" },
  ],
  actions: [
    { name: "publish", label: "Publish", show: (r) => r.status === "draft" },
    { name: "cancel", label: "Cancel", show: (r) => r.status !== "cancelled" },
    { name: "reopen", label: "Reopen", show: (r) => r.status === "cancelled" },
  ],
};

export const RESOURCES: Resource[] = [SPEAKERS, ROOMS, SESSIONS];

export const STATUS_OPTIONS = STATUSES;
export const PAGE_SIZE = 20;
