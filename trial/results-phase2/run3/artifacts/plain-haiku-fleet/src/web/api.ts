export type Fuel = "diesel" | "petrol" | "electric";

export interface Van {
  id: string;
  plate: string;
  make: string;
  fuel: Fuel;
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

export interface ReadingPage {
  items: Reading[];
  total: number;
}

export interface VanInput {
  plate: string;
  make: string;
  fuel: Fuel;
  tankLitres: number | null;
}

export interface ReadingInput {
  vanId: string;
  readAt: string;
  odometerKm: number;
  litres: number | null;
  cost: number | null;
  driver: string;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function send<T>(method: string, path: string, body: string | undefined, contentType: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = contentType;
  const res = await fetch(path, { method, headers, body });
  if (res.status === 204) return undefined as unknown as T;
  const text = await res.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = undefined;
    }
  }
  if (!res.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data
        ? String(data.error)
        : `The server answered ${res.status}`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export function api<T>(method: string, path: string, json?: unknown): Promise<T> {
  return send<T>(method, path, json === undefined ? undefined : JSON.stringify(json), "application/json");
}

export function sendCsv<T>(path: string, text: string): Promise<T> {
  return send<T>("POST", path, text, "text/csv");
}

/** A query string from the parameters that have a value; empty ones are left out. */
export function qs(params: Record<string, string | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value ?? "")}`);
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}
