import type { Contact, ContactInput, ContactPage } from "../shared/contacts";

// Thrown for any refused or failed request; the message is the server's `error`.
export class ApiError extends Error {}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(url, init);
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      data !== null && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `request failed (${res.status})`;
    throw new ApiError(message);
  }
  return data as T;
}

export const api = {
  list: (limit: number, offset: number) =>
    call<ContactPage>("GET", `/contacts?limit=${limit}&offset=${offset}`),
  get: (id: string) => call<Contact>("GET", `/contacts/${encodeURIComponent(id)}`),
  create: (input: ContactInput) => call<Contact>("POST", "/contacts", input),
  remove: (id: string) => call<void>("DELETE", `/contacts/${encodeURIComponent(id)}`),
};
