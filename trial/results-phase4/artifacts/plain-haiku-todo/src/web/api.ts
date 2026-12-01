export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string };

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function errorMessage(parsed: unknown, status: number): string {
  if (parsed && typeof parsed === "object" && "error" in parsed && typeof parsed.error === "string") {
    return parsed.error;
  }
  return `request failed (${status})`;
}

// Calls the todos API. `path` is relative to /todos ("" for the collection, "/<id>" for one todo).
export async function request<T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(`/todos${path}`, init);
  } catch {
    return { ok: false, status: 0, error: "could not reach the server" };
  }

  const parsed = parseJson(await response.text());
  if (response.ok) {
    return { ok: true, status: response.status, data: parsed as T };
  }
  return { ok: false, status: response.status, error: errorMessage(parsed, response.status) };
}
