export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Who the UI acts as. With no user name set, no identity header is sent.
export function identityHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const userId = localStorage.getItem("codegen-user-id");
  if (userId) {
    headers["x-user-id"] = userId;
    const role = localStorage.getItem("codegen-user-role");
    if (role) headers["x-user-role"] = role;
  }
  return headers;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = identityHeaders();
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(path, init);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const message = data && typeof data.error === "string" ? data.error : res.statusText;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}
