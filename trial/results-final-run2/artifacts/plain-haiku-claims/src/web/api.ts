export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The name and role the UI acts as, kept in the browser. */
function identityHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const id = localStorage.getItem('codegen-user-id');
  if (id) {
    headers['x-user-id'] = id;
    const role = localStorage.getItem('codegen-user-role');
    if (role) headers['x-user-role'] = role;
  }
  return headers;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers = identityHeaders();
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(path, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = undefined;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }
  if (!res.ok) {
    const message = data && typeof data === 'object' && 'error' in data ? String(data.error) : res.statusText;
    throw new ApiError(res.status, message || `Request failed with ${res.status}`);
  }
  return data as T;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong';
}
