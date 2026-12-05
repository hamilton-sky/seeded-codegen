export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function unwrap<T>(res: Response): Promise<T> {
  if (res.status === 204) {
    return undefined as T;
  }
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed with status ${res.status}`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit =
    body === undefined
      ? { method }
      : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  return fetch(url, init).then((res) => unwrap<T>(res));
}

export function importReadingsCsv(text: string): Promise<{ imported: number }> {
  return fetch("/readings/import", {
    method: "POST",
    headers: { "Content-Type": "text/csv" },
    body: text,
  }).then((res) => unwrap<{ imported: number }>(res));
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}
