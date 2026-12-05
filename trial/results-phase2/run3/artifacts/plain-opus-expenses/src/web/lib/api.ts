import { create } from "zustand";

export const USER_KEY = "codegen-user-id";
export const ROLE_KEY = "codegen-user-role";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "ApiError";
  }
}

function readUser(): { id: string | null; role: string | null } {
  try {
    const id = localStorage.getItem(USER_KEY) || null;
    const role = localStorage.getItem(ROLE_KEY) || null;
    return { id, role: id ? role : null };
  } catch {
    return { id: null, role: null };
  }
}

/** Who the UI acts as; starts with nobody unless localStorage says otherwise. */
export const useUserStore = create<{
  id: string | null;
  role: string | null;
  setUser: (id: string | null, role: string | null) => void;
}>()((set) => ({
  ...readUser(),
  setUser: (id, role) => {
    if (id) localStorage.setItem(USER_KEY, id);
    else localStorage.removeItem(USER_KEY);
    if (id && role) localStorage.setItem(ROLE_KEY, role);
    else localStorage.removeItem(ROLE_KEY);
    set({ id, role: id ? role : null });
  },
}));

export function authHeaders(): Record<string, string> {
  const { id, role } = readUser();
  const headers: Record<string, string> = {};
  if (id) {
    headers["x-user-id"] = id;
    if (role) headers["x-user-role"] = role;
  }
  return headers;
}

type Options = { method?: string; body?: unknown; form?: FormData };

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const headers = authHeaders();
  let body: BodyInit | undefined;
  if (options.form) body = options.form;
  else if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  let res: Response;
  try {
    res = await fetch(path, { method: options.method ?? "GET", headers, body });
  } catch {
    throw new ApiError(0, "Could not reach the server");
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string"
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

/** Downloads GET /expenses.csv with the caller's headers and saves it. */
export async function downloadCsv(query: string): Promise<void> {
  const res = await fetch(`/expenses.csv${query ? `?${query}` : ""}`, { headers: authHeaders() });
  if (!res.ok) {
    let message = `Download failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // keep the generic message
    }
    throw new ApiError(res.status, message);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "expenses.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
