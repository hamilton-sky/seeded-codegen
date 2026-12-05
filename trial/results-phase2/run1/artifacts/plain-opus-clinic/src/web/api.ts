export type Row = { id: string } & Record<string, unknown>;
export type Page = { items: Row[]; total: number };

export const USER_KEY = "codegen-user-id";
export const ROLE_KEY = "codegen-user-role";

export function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function authHeaders(): Record<string, string> {
  const userId = readStorage(USER_KEY);
  if (!userId) return {};
  const role = readStorage(ROLE_KEY);
  return role ? { "x-user-id": userId, "x-user-role": role } : { "x-user-id": userId };
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json", ...authHeaders() };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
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
      data && typeof data === "object" && "error" in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** A non-paginated collection, in the same shape as a page. */
export function fetchAll(path: string): Promise<Page> {
  return api<Row[]>("GET", `/${path}`).then((items) => ({ items, total: items.length }));
}
