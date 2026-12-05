// One fetch wrapper for every request the UI makes. Errors carry the server's
// `error` message, which is what the pages show.
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const response = await fetch(path, init);
  if (response.status === 204) return undefined as T;
  const data = (await response.json().catch(() => ({}))) as { error?: unknown };
  if (!response.ok) {
    throw new Error(
      typeof data.error === "string" ? data.error : `Request failed with status ${response.status}`,
    );
  }
  return data as T;
}
