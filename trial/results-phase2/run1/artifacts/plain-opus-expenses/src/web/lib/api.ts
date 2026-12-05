import type { Upload } from "../../shared/files.ts";

export const USER_KEY = "codegen-user-id";
export const ROLE_KEY = "codegen-user-role";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function currentUser(): { id: string | null; role: string | null } {
  try {
    const id = localStorage.getItem(USER_KEY) || null;
    const role = localStorage.getItem(ROLE_KEY) || null;
    return { id, role };
  } catch {
    return { id: null, role: null };
  }
}

/** x-user-id (and x-user-role) from localStorage; nothing when nobody is signed in. */
export function authHeaders(): Record<string, string> {
  const { id, role } = currentUser();
  const headers: Record<string, string> = {};
  if (id) {
    headers["x-user-id"] = id;
    if (role) headers["x-user-role"] = role;
  }
  return headers;
}

async function errorFrom(res: Response): Promise<ApiError> {
  let message = `${res.status} ${res.statusText}`;
  try {
    const body = (await res.json()) as { error?: unknown };
    if (body && typeof body.error === "string") message = body.error;
  } catch {
    /* not JSON */
  }
  return new ApiError(res.status, message);
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers = authHeaders();
  if (init.body !== undefined) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, "The server could not be reached");
  }
  if (!res.ok) throw await errorFrom(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function uploadFile(file: File): Promise<Upload> {
  const form = new FormData();
  form.append("file", file, file.name);
  const res = await fetch("/files", { method: "POST", body: form, headers: authHeaders() });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()) as Upload;
}

export async function downloadCsv(path: string, filename: string): Promise<void> {
  const res = await fetch(path, { headers: authHeaders() });
  if (!res.ok) throw await errorFrom(res);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
