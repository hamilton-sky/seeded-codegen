import type { FileInfo } from '../../shared/types.ts';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Who the UI acts as. Nobody is signed in until the user name is set. */
export function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const id = localStorage.getItem('codegen-user-id');
  if (!id) return headers;
  headers['x-user-id'] = id;
  const role = localStorage.getItem('codegen-user-role');
  if (role) headers['x-user-role'] = role;
  return headers;
}

export function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Something went wrong';
}

async function errorFrom(res: Response): Promise<ApiError> {
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { ...authHeaders() };
  let payload: string | undefined;
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(path, { method, headers, body: payload });
  if (!res.ok) throw await errorFrom(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function uploadFile(file: File): Promise<FileInfo> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/files', { method: 'POST', headers: authHeaders(), body: form });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()) as FileInfo;
}
