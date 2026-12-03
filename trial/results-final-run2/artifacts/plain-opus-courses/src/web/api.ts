import { QueryClient, useQuery } from "@tanstack/react-query";
import { resources, type ResourcePath, type Row } from "./resources";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 },
  },
});

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  try {
    const user = localStorage.getItem("codegen-user-id");
    const role = localStorage.getItem("codegen-user-role");
    if (user) {
      headers["x-user-id"] = user;
      if (role) headers["x-user-role"] = role;
    }
  } catch {
    /* storage unavailable */
  }
  return headers;
}

export async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", ...authHeaders() };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "The server could not be reached.");
  }
  if (response.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed (${response.status})`;
    throw new ApiError(response.status, message);
  }
  return data as T;
}

export interface Page {
  items: Row[];
  total: number;
}

/** Every row of a resource, for reference dropdowns and cells. */
export function useAllRows(path: ResourcePath, enabled = true) {
  return useQuery({
    queryKey: ["all", path],
    enabled,
    queryFn: async (): Promise<Row[]> => {
      if (resources[path].paginated) {
        const page = await request<Page>("GET", `/${path}?limit=100000`);
        return page.items;
      }
      return request<Row[]>("GET", `/${path}`);
    },
  });
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
