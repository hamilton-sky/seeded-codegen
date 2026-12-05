export interface Van {
  id: string;
  plate: string;
  make: string;
  fuel: "diesel" | "petrol" | "electric";
  tankLitres: number | null;
  odometerKm: number | null;
  readingCount: number;
  litresTotal: number;
  costTotal: number;
}

export interface Reading {
  id: string;
  vanId: string;
  readAt: string;
  odometerKm: number;
  litres: number | null;
  cost: number | null;
  driver: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
}

export interface VanBody {
  plate: string;
  make: string;
  fuel: string;
  tankLitres: number | null;
}

export interface ReadingBody {
  vanId: string;
  readAt: string;
  odometerKm: number;
  litres: number | null;
  cost: number | null;
  driver: string;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parse<T>(response: Response): Promise<T> {
  if (response.status === 204) {
    return undefined as T;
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
      typeof data === "object" && data !== null && "error" in data
        ? String(data.error)
        : response.statusText || `HTTP ${response.status}`;
    throw new ApiError(response.status, message);
  }
  return data as T;
}

export function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  return fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then((response) => parse<T>(response));
}

export function importReadings(csv: string): Promise<{ imported: number }> {
  return fetch("/readings/import", {
    method: "POST",
    headers: { "Content-Type": "text/csv" },
    body: csv,
  }).then((response) => parse<{ imported: number }>(response));
}

/** A number as it is written: 2 not 2.0, nothing for an empty value. */
export function fmt(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}
