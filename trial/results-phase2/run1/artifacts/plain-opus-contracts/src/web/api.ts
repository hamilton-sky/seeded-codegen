import { QueryClient } from "@tanstack/react-query";

export class ApiError extends Error {
  status: number;
  fields?: Record<string, string>;
  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export type Page<T> = { items: T[]; total: number };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

async function parse(res: Response): Promise<unknown> {
  if (res.status === 204) return null;
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const b = (body ?? {}) as { error?: string; fields?: Record<string, string> };
    throw new ApiError(res.status, b.error ?? `Request failed (${res.status})`, b.fields);
  }
  return body;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "The server could not be reached");
  }
  return (await parse(res)) as T;
}

export async function uploadFile(file: File): Promise<{ id: string; filename: string; isPdf: boolean }> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/files", { method: "POST", body: form });
  return (await parse(res)) as { id: string; filename: string; isPdf: boolean };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
