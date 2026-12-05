export class ApiError extends Error {}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

/** The signed-in user, as the browser keeps it. Nobody is signed in until a name is set. */
export function currentUser(): { id: string | null; role: string | null } {
  return {
    id: localStorage.getItem("codegen-user-id"),
    role: localStorage.getItem("codegen-user-role"),
  };
}

/** One request to the API. Sends the caller's identity, and throws with the server's message on failure. */
export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const { id, role } = currentUser();
  if (id) {
    headers["x-user-id"] = id;
    if (role) headers["x-user-role"] = role;
  }
  let payload: BodyInit | undefined;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(url, { method, headers, body: payload });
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
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiError(message);
  }
  return data as T;
}
