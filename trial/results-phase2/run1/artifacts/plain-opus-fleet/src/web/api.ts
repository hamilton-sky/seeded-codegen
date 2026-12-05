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

export async function api<T>(method: string, path: string, body?: unknown, contentType?: string): Promise<T> {
  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;
  if (body !== undefined) {
    if (contentType) {
      headers["content-type"] = contentType;
      payload = body as BodyInit;
    } else {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
  }
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: payload });
  } catch {
    throw new ApiError(0, "The server could not be reached.");
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message =
      data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export function show(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}
