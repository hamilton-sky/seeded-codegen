import { readIdentity } from './identity.ts';

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong.';
}

function identityHeaders(): Record<string, string> {
  const { id, role } = readIdentity();
  const headers: Record<string, string> = {};
  if (id) {
    headers['x-user-id'] = id;
    if (role) headers['x-user-role'] = role;
  }
  return headers;
}

async function readOrThrow<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Request failed (${res.status}).`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = identityHeaders();
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  return readOrThrow<T>(await fetch(path, init));
}

export interface UploadedFile {
  id: string;
  filename: string;
  mimeType: string;
}

export async function uploadPhoto(file: File): Promise<UploadedFile> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/files', { method: 'POST', headers: identityHeaders(), body: form });
  return readOrThrow<UploadedFile>(res);
}
