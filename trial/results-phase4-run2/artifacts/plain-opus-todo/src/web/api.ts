import type { CreateTodo, ReplaceTodo, Todo } from "../shared/todos.ts";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Could not reach the server");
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

export const todosApi = {
  list: () => request<Todo[]>("GET", "/todos"),
  get: (id: string) => request<Todo>("GET", `/todos/${encodeURIComponent(id)}`),
  create: (input: CreateTodo) => request<Todo>("POST", "/todos", input),
  replace: (id: string, input: ReplaceTodo) => request<Todo>("PUT", `/todos/${encodeURIComponent(id)}`, input),
  remove: (id: string) => request<void>("DELETE", `/todos/${encodeURIComponent(id)}`),
};

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
