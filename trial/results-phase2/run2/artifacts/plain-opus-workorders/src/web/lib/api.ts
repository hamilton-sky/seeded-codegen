import { QueryClient } from "@tanstack/react-query";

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
    const id = localStorage.getItem(USER_KEY);
    const role = localStorage.getItem(ROLE_KEY);
    return { id: id || null, role: role || null };
  } catch {
    return { id: null, role: null };
  }
}

function authHeaders(): Record<string, string> {
  const { id, role } = currentUser();
  const h: Record<string, string> = {};
  if (id) {
    h["x-user-id"] = id;
    if (role) h["x-user-role"] = role;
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
    const msg =
      data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = authHeaders();
  if (body !== undefined) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "Cannot reach the server");
  }
  return handle<T>(res);
}

export async function uploadFile(file: File): Promise<{ id: string }> {
  const fd = new FormData();
  fd.append("file", file);
  let res: Response;
  try {
    res = await fetch("/files", { method: "POST", headers: authHeaders(), body: fd });
  } catch {
    throw new ApiError(0, "Cannot reach the server");
  }
  return handle<{ id: string }>(res);
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 1,
      staleTime: 5_000,
      refetchOnWindowFocus: false,
    },
  },
});

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
