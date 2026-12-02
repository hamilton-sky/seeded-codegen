import { useEffect, useState, type ReactNode } from "react";
import { messageOf } from "./api.ts";

export type Loaded<T> = { loading: boolean; data?: T; error?: string };

// Runs a load when the deps change; `loading` drives the aria-busy wrapper.
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): Loaded<T> {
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
    // The caller lists every value `load` depends on in `deps`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export function Alert({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <p role="alert" data-testid={testId}>
      {children}
    </p>
  );
}

// A refusal for the whole form: shown under the resource's alert test id, with its own form-error id.
export function FormError({ resource, message }: { resource: string; message: string }) {
  return (
    <div role="alert" data-testid={`${resource}-alert`}>
      <p data-testid={`${resource}-form-error`}>{message}</p>
    </div>
  );
}

export function busyProps(loading: boolean): { "aria-busy"?: "true" } {
  return loading ? { "aria-busy": "true" } : {};
}
