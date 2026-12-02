import { Fragment, type ReactNode } from "react";

export function Alert({ testid, children }: { testid: string; children: ReactNode }) {
  return (
    <div role="alert" className="alert" data-testid={testid}>
      {children}
    </div>
  );
}

// Labels and values as <dt>/<dd> pairs inside a <dl>.
export function DefinitionList({ testid, rows }: { testid: string; rows: [string, string][] }) {
  return (
    <dl className="details" data-testid={testid}>
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

// A native dialog, open; only its confirm button deletes.
export function ConfirmDialog({
  message,
  confirmTestId,
  busy,
  onConfirm,
  onCancel,
}: {
  message: string;
  confirmTestId: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <dialog open className="confirm">
      <p>{message}</p>
      <div className="actions">
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="danger" data-testid={confirmTestId} onClick={onConfirm} disabled={busy}>
          Delete
        </button>
      </div>
    </dialog>
  );
}
