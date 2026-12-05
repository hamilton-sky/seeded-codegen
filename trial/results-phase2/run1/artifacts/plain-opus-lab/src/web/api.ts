import { QueryClient } from "@tanstack/react-query";

export const KINDS = ["blood", "tissue", "water", "soil"] as const;
export const STATUSES = ["received", "in-analysis", "reported", "disposed"] as const;
export const STEPS = ["received", "moved", "aliquoted", "analysed", "disposed"] as const;

export type Sample = {
  id: string;
  number: string;
  kind: string;
  collectedAt: string;
  location: string;
  temperature: number;
  notes: string | null;
  status: string;
  archivedAt: string | null;
  handlingCount: number;
};

export type Handling = {
  id: string;
  sampleId: string;
  sampleNumber?: string;
  handledBy: string;
  handledAt: string;
  step: string;
  note: string | null;
};

export type Page<T> = { items: T[]; total: number };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "The server could not be reached.");
  }
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed (${response.status})`;
    throw new ApiError(response.status, message);
  }
  return data as T;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: 5_000,
    },
  },
});

/** Normalises a typed date or date-time to one with a zone: a bare date or time is taken as UTC. */
export function toZoned(value: string): string {
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return `${text}T00:00:00Z`;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text)) {
    return `${text.replace(" ", "T")}Z`;
  }
  return text;
}

/** True when the text is a date-time carrying a zone (Z or ±hh:mm). */
export function isZonedDateTime(value: string): boolean {
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|z|[+-]\d{2}:?\d{2})$/.test(text)) {
    return false;
  }
  return !Number.isNaN(Date.parse(text.replace(" ", "T")));
}
