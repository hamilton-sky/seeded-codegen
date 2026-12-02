import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import type { ZodError } from "zod";

// Moves within the page: pushes the URL and tells the App to re-read it (no full page load).
export function navigate(to: string): void {
  window.history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function Link({ to, children }: { to: string; children: ReactNode }) {
  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  }
  return (
    <a href={to} onClick={onClick}>
      {children}
    </a>
  );
}

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// The first message per field, keyed by the field name.
export function fieldErrorsOf(error: ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "");
    if (key && !errors[key]) errors[key] = issue.message;
  }
  return errors;
}

interface Snapshot<T> {
  loading: boolean;
  data?: T;
  error?: string;
}

export interface Resource<T> extends Snapshot<T> {
  setData: (data: T) => void;
}

// Loads once when the component mounts. Pages are remounted on each route change (see App).
export function useResource<T>(load: () => Promise<T>): Resource<T> {
  const [state, setState] = useState<Snapshot<T>>({ loading: true });

  useEffect(() => {
    let active = true;
    load().then(
      (data) => {
        if (active) setState({ loading: false, data });
      },
      (err: unknown) => {
        if (active) setState({ loading: false, error: messageOf(err) });
      },
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { ...state, setData: (data: T) => setState({ loading: false, data }) };
}

export function Alert({ testid, message }: { testid: string; message: string }) {
  return (
    <p role="alert" className="alert" data-testid={testid}>
      {message}
    </p>
  );
}

export function FormError({ testid, message }: { testid: string; message: string | undefined }) {
  if (!message) return null;
  return <Alert testid={testid} message={message} />;
}

export function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error && (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
