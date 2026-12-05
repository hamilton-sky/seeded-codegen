export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const USER_KEY = "codegen-user-id";
export const ROLE_KEY = "codegen-user-role";

function read(key: string): string | null {
  try {
    const v = window.localStorage.getItem(key);
    return v && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

export function storedSession(): { userId: string | null; role: string | null } {
  const userId = read(USER_KEY);
  return { userId, role: userId ? read(ROLE_KEY) : null };
}

export function authHeaders(): Record<string, string> {
  const { userId, role } = storedSession();
  const headers: Record<string, string> = {};
  if (userId) {
    headers["x-user-id"] = userId;
    if (role) headers["x-user-role"] = role;
  }
  return headers;
}

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers = authHeaders();
  if (body !== undefined) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "Could not reach the server");
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const message =
      data && typeof data === "object" && typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export type Row = { id: string } & Record<string, unknown>;

export async function fetchList(path: string, params?: URLSearchParams): Promise<{ items: Row[]; total: number }> {
  const qs = params ? params.toString() : "";
  const data = await api<unknown>("GET", `/${path}${qs ? `?${qs}` : ""}`);
  if (Array.isArray(data)) return { items: data as Row[], total: data.length };
  return data as { items: Row[]; total: number };
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}
