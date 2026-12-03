import { useSession } from "./state.ts";

export type Row = { id: string } & Record<string, unknown>;

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** One call to the API at the root. Sends the signed-in user as headers when there is one. */
export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const { userId, role } = useSession.getState();
  const headers: Record<string, string> = {};
  if (userId.trim() !== "") headers["x-user-id"] = userId.trim();
  if (role !== "") headers["x-user-role"] = role;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = (data as { error?: unknown }).error;
    throw new ApiError(res.status, typeof message === "string" ? message : `request failed (${res.status})`);
  }
  return data as T;
}

/** Every row of a resource, reading pages as needed. */
export async function fetchAll(path: string): Promise<Row[]> {
  const first = await api<Row[] | { items: Row[]; total: number }>("GET", `/${path}?limit=100`);
  if (Array.isArray(first)) return first;
  const rows = [...first.items];
  while (rows.length < first.total) {
    const page = await api<{ items: Row[]; total: number }>(
      "GET",
      `/${path}?limit=100&offset=${rows.length}`,
    );
    if (page.items.length === 0) break;
    rows.push(...page.items);
  }
  return rows;
}
