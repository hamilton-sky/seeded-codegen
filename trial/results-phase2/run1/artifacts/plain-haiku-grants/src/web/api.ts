import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

const USER_KEY = "codegen-user-id";
const ROLE_KEY = "codegen-user-role";

export interface Identity {
  userId?: string;
  role?: string;
}

/** Who the UI acts as. Nobody is signed in until a user name is stored. */
export function getIdentity(): Identity {
  try {
    const userId = localStorage.getItem(USER_KEY)?.trim() || undefined;
    const role = localStorage.getItem(ROLE_KEY)?.trim() || undefined;
    return { userId, role: userId ? role : undefined };
  } catch {
    return {};
  }
}

export function setIdentity(userId: string, role: string): void {
  if (userId) localStorage.setItem(USER_KEY, userId);
  else localStorage.removeItem(USER_KEY);
  if (userId && role) localStorage.setItem(ROLE_KEY, role);
  else localStorage.removeItem(ROLE_KEY);
}

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** One request to the API at the root of the server. Resolves to undefined for 204. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const identity = getIdentity();
  if (identity.userId) headers["x-user-id"] = identity.userId;
  if (identity.userId && identity.role) headers["x-user-role"] = identity.role;
  if (body !== undefined) headers["content-type"] = "application/json";

  const res = await fetch(`/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }
  if (!res.ok) {
    const message = (data as { error?: string } | undefined)?.error;
    throw new ApiError(res.status, message ?? `Request failed (${res.status})`);
  }
  return data as T;
}
