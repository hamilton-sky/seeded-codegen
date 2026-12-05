import { QueryClient } from "@tanstack/react-query";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const USER_KEY = "codegen-user-id";
export const ROLE_KEY = "codegen-user-role";

/** Who the UI acts as: nobody until a user name is stored. */
function identityHeaders(): Record<string, string> {
  const user = localStorage.getItem(USER_KEY);
  const role = localStorage.getItem(ROLE_KEY);
  if (!user) return {};
  return role ? { "x-user-id": user, "x-user-role": role } : { "x-user-id": user };
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json", ...identityHeaders() };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) {
    throw new ApiError(res.status, data?.error ?? `The request failed (${res.status})`);
  }
  return data as T;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) => !(error instanceof ApiError) && count < 2,
      staleTime: 5_000,
    },
  },
});
