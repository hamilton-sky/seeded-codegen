import type { Level, SessionStatus, Track } from "./common.ts";

export interface Page<T> {
  items: T[];
  total: number;
}

export interface Speaker {
  id: string;
  fullName: string;
  email: string;
  bio: string | null;
  website: string | null;
  sessionCount: number;
}

export interface Room {
  id: string;
  name: string;
  capacity: number;
}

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
  status: SessionStatus;
}
