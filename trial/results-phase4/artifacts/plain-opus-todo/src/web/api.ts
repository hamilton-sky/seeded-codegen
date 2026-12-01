import type { Todo } from "../shared/todos.ts";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? { accept: "application/json" } : { "content-type": "application/json", accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Could not reach the server");
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export const api = {
  list: () => request<Todo[]>("GET", "/todos"),
  get: (id: string) => request<Todo>("GET", `/todos/${encodeURIComponent(id)}`),
  create: (body: { title: string; completed: boolean }) => request<Todo>("POST", "/todos", body),
  replace: (id: string, body: { title: string; completed: boolean }) =>
    request<Todo>("PUT", `/todos/${encodeURIComponent(id)}`, body),
  remove: (id: string) => request<void>("DELETE", `/todos/${encodeURIComponent(id)}`),
};

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
