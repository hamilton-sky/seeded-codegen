import type { ComponentProps, ReactNode } from "react";
import type { ZodError } from "zod";
import { navigate } from "./router.tsx";

// An in-app link: clicks go through the router, so the page is never fully reloaded.
export function Link(props: ComponentProps<"a"> & { to: string }) {
  const { to, onClick, children, ...rest } = props;
  return (
    <a
      {...rest}
      href={to}
      onClick={(event) => {
        onClick?.(event);
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

export function Alert({ testid, children }: { testid: string; children: ReactNode }) {
  return (
    <div role="alert" className="alert" data-testid={testid}>
      {children}
    </div>
  );
}

export function FormError({ testid, message }: { testid: string; message: string | null }) {
  if (!message) return null;
  return <Alert testid={testid}>{message}</Alert>;
}

export function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} className="field-error">
      {message}
    </p>
  );
}

export function Busy() {
  return (
    <div aria-busy="true" className="busy">
      Loading…
    </div>
  );
}

export function ConfirmDelete(props: {
  testid: string;
  what: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <dialog open className="confirm-dialog" aria-label={`Delete this ${props.what}`}>
      <p>Delete this {props.what}? This cannot be undone.</p>
      <div className="actions">
        <button type="button" data-testid={props.testid} onClick={props.onConfirm}>
          Delete
        </button>
        <button type="button" className="secondary" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

export function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}

// The first message for each field, keyed by the field's name.
export function fieldErrorsOf(error: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "");
    if (key !== "" && out[key] === undefined) out[key] = issue.message;
  }
  return out;
}
