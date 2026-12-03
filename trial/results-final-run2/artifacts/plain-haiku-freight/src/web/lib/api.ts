export type Row = Record<string, unknown>;

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function errorText(data: unknown): string | null {
  if (typeof data === "object" && data !== null && "error" in data) {
    const value = (data as { error: unknown }).error;
    if (typeof value === "string") return value;
  }
  return null;
}

/** One request to the API at the root of the server. Refusals throw an ApiError with the server's message. */
export async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  let payload: string | undefined;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const response = await fetch(url, { method, headers, body: payload });
  if (response.status === 204) return undefined as unknown as T;
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    throw new ApiError(response.status, errorText(data) ?? `Request failed with status ${response.status}`);
  }
  return data as T;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
