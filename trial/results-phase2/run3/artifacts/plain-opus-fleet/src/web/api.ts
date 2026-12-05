import { QueryClient } from "@tanstack/react-query";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

export async function api<T>(
  path: string,
  opts: { method?: string; json?: unknown; body?: string; contentType?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  let body: string | undefined = opts.body;
  if (opts.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.json);
  } else if (opts.contentType) {
    headers["Content-Type"] = opts.contentType;
  }
  let res: Response;
  try {
    res = await fetch(path, { method: opts.method ?? "GET", headers, body });
  } catch {
    throw new ApiError(0, "The server can't be reached.");
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg =
      data && typeof data === "object" && "error" in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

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

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
