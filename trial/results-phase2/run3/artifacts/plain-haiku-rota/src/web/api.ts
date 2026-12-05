/** The signed-in user comes from localStorage, as the brief's codegen-user-* keys. */
function identityHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const userId = localStorage.getItem("codegen-user-id");
  if (userId) {
    headers["x-user-id"] = userId;
    const role = localStorage.getItem("codegen-user-role");
    if (role) headers["x-user-role"] = role;
  }
  return headers;
}

export class ApiFailure extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** One request to the API. `path` has no leading slash, e.g. "shifts?status=open". */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = identityHeaders();
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiFailure(res.status, data.error ?? res.statusText);
  return data as T;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}
