import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const AREAS = ["billing", "delivery", "product", "support", "website"] as const;
export const CHANNELS = ["email", "app", "phone", "store"] as const;
export const STATUSES = ["new", "triaged", "closed"] as const;
export const SENTIMENTS = ["detractor", "passive", "promoter"] as const;
export const PAGE_SIZE = 20;

export type Status = (typeof STATUSES)[number];
export type Sentiment = (typeof SENTIMENTS)[number];

export interface Topic {
  id: string;
  name: string;
  feedbackCount: number;
  averageScore: number | null;
}

export interface Feedback {
  id: string;
  score: number;
  comment: string;
  channel: string;
  areas: string[];
  topicIds: string[];
  customerEmail: string | null;
  receivedAt: string;
  sentiment: Sentiment;
  status: Status;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init?.body !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiError(0, "Could not reach the server");
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    if (data !== null && typeof data === "object" && "error" in data) {
      const error = (data as { error: unknown }).error;
      if (typeof error === "string" && error) message = error;
    }
    throw new ApiError(response.status, message);
  }
  return data as T;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}

/** A field's label: `customerEmail` becomes `Customer email`. */
export function labelOf(field: string): string {
  const spaced = field.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function sentimentOf(score: number): Sentiment {
  if (score <= 6) return "detractor";
  if (score <= 8) return "passive";
  return "promoter";
}

const ZONED_TIME =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;

/** Checks a date-time typed with its zone; gives an error message or null. */
export function checkZonedTime(value: string): string | null {
  const text = value.trim();
  if (!ZONED_TIME.test(text)) return "Use a date and time with a zone, like 2026-11-28T18:20:00Z";
  const time = Date.parse(text.replace(" ", "T"));
  if (Number.isNaN(time)) return "Not a valid date and time";
  if (time > Date.now() + 5000) return "Cannot be in the future";
  return null;
}

/** Turns what was typed in a time filter into an API time: a bare date or a zoneless time is UTC. */
export function filterTime(value: string, end: boolean): string {
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    if (!end) return `${text}T00:00:00Z`;
    const next = new Date(`${text}T00:00:00Z`);
    if (Number.isNaN(next.getTime())) return text;
    next.setUTCDate(next.getUTCDate() + 1);
    return next.toISOString().replace(".000Z", "Z");
  }
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(text)) return text;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(text)) return `${text.replace(" ", "T")}Z`;
  return text;
}

export function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
