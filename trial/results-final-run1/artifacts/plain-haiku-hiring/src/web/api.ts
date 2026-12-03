import { useIdentity } from "./identity.ts";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Calls the API at the server root, sending the signed-in user as request headers.
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { name, role } = useIdentity.getState();
  const headers: Record<string, string> = {};
  if (name.trim()) headers["x-user-id"] = name.trim();
  if (role) headers["x-user-role"] = role;
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`/${path}`, init);
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${response.status})`;
    throw new ApiError(response.status, message);
  }
  return data as T;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}
