export class ApiFailure extends Error {}

export type Row = { id: string } & Record<string, any>;

// Who is acting, from localStorage. With no user name set, nothing is sent.
export function identityHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const id = localStorage.getItem("codegen-user-id");
  if (id) {
    headers["x-user-id"] = id;
    const role = localStorage.getItem("codegen-user-role");
    if (role) headers["x-user-role"] = role;
  }
  return headers;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = identityHeaders();
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiFailure(typeof data?.error === "string" ? data.error : `request failed (${res.status})`);
  }
  return data as T;
}
