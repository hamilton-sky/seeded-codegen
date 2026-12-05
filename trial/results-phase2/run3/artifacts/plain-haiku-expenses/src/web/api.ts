import type { UploadedFile } from '../shared/models.ts';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Who the UI acts as, from the keys the sign-in control (or a test) sets. */
export function identityHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const id = localStorage.getItem('codegen-user-id');
  const role = localStorage.getItem('codegen-user-role');
  if (id) {
    headers['x-user-id'] = id;
    if (role) headers['x-user-role'] = role;
  }
  return headers;
}

/** The ApiError for a failed response, with the server's message under "error". */
export async function failure(res: Response): Promise<ApiError> {
  const data: unknown = await res.json().catch(() => null);
  const message =
    typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string'
      ? data.error
      : `request failed (${res.status})`;
  return new ApiError(res.status, message);
}

export async function apiFetch<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { ...identityHeaders() };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw await failure(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Uploads a receipt: POST /files with the file under "file". */
export async function uploadFile(file: File): Promise<UploadedFile> {
  const form = new FormData();
  form.append('file', file, file.name);
  const res = await fetch('/files', { method: 'POST', headers: identityHeaders(), body: form });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as UploadedFile;
}
