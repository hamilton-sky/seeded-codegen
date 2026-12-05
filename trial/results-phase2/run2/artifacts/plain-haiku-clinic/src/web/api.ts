import { useSession } from "./session.ts";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// One request to the API at the root of the same origin. Sends who we act as, when set.
export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const { userId, role } = useSession.getState();
  if (userId) {
    headers["x-user-id"] = userId;
    if (role) headers["x-user-role"] = role;
  }
  if (body !== undefined) headers["content-type"] = "application/json";

  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : res.statusText || "request failed";
    throw new ApiError(res.status, message);
  }
  return data as T;
}
