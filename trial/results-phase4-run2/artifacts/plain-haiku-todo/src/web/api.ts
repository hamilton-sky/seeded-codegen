export type Result<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string };

// Sends a JSON request to the API on this server and returns the answer or its error message.
export async function request<T>(method: string, url: string, body?: unknown): Promise<Result<T>> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    return { ok: false, status: 0, error: "could not reach the server" };
  }

  if (response.status === 204) {
    return { ok: true, status: 204, data: undefined as T };
  }

  const json = (await response.json().catch(() => null)) as { error?: unknown } | null;
  if (!response.ok) {
    const error = typeof json?.error === "string" ? json.error : `request failed (${response.status})`;
    return { ok: false, status: response.status, error };
  }
  return { ok: true, status: response.status, data: json as T };
}
