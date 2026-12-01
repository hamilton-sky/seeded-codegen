import { useEffect, useState } from "react";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Calls the API at the server root. The server answers JSON; errors carry an `error` message.
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/${path}`, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data: unknown = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : `request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : "request failed";
}

export function go(path: string): void {
  window.location.assign(path);
}

export type Loaded<T> = {
  loading: boolean;
  data?: T;
  error?: string;
};

// Runs `load` on mount and whenever `key` changes.
export function useLoad<T>(load: () => Promise<T>, key: string): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({ loading: true });
  useEffect(() => {
    let alive = true;
    setState({ loading: true });
    load().then(
      (data) => {
        if (alive) setState({ loading: false, data });
      },
      (err: unknown) => {
        if (alive) setState({ loading: false, error: messageOf(err) });
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}
