export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const USER_KEY = "codegen-user-id";
export const ROLE_KEY = "codegen-user-role";

export function authHeaders(): Record<string, string> {
  const h: Record<string, string> = {};
  try {
    const user = localStorage.getItem(USER_KEY);
    const role = localStorage.getItem(ROLE_KEY);
    if (user) {
      h["x-user-id"] = user;
      if (role) h["x-user-role"] = role;
    }
  } catch {
    /* storage unavailable: act as nobody */
  }
  return h;
}

async function handle<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = authHeaders();
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return handle<T>(res);
}

export async function upload(file: File): Promise<{ id: string; url: string; filename: string }> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/files", { method: "POST", headers: authHeaders(), body: form });
  return handle(res);
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
