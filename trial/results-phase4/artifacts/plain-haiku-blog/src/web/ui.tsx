import type { ReactNode } from "react";

export function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <header>
        <nav>
          <a href="/ui/authors">Authors</a>
          <a href="/ui/posts">Posts</a>
        </nav>
      </header>
      <main>{children}</main>
    </>
  );
}

export function Busy() {
  return (
    <div aria-busy="true" className="busy">
      Loading…
    </div>
  );
}

export function Alert({ testid, message }: { testid: string; message: string }) {
  return (
    <div className="alert" role="alert" data-testid={testid}>
      {message}
    </div>
  );
}

export function FieldRow({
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
      {error ? (
        <div id={`${id}-error`} className="field-error">
          {error}
        </div>
      ) : null}
    </div>
  );
}

export function ConfirmDelete({
  testid,
  label,
  onConfirm,
  onCancel,
}: {
  testid: string;
  label: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <dialog className="confirm" open aria-label={`Delete ${label}`}>
      <p>Delete this {label}? This cannot be undone.</p>
      <div className="actions">
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" data-testid={testid} onClick={onConfirm}>
          Delete
        </button>
      </div>
    </dialog>
  );
}

export function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}
