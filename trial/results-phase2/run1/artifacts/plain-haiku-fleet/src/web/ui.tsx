import { Alert, Button, Skeleton, Typography } from "@mui/material";
import { motion } from "motion/react";
import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { Link as RouterLink, Outlet } from "react-router-dom";
import { useThemeMode } from "./theme";

export function Shell() {
  const { mode, setMode } = useThemeMode();
  return (
    <div>
      <header className="topbar">
        <Typography variant="subtitle1" sx={{ fontWeight: 600, mr: 2 }}>
          Fleet log
        </Typography>
        <Button component={RouterLink} to="/vans" data-testid="nav-vans" color="inherit">
          Vans
        </Button>
        <Button component={RouterLink} to="/readings" data-testid="nav-readings" color="inherit">
          Readings
        </Button>
        <span className="spacer" />
        <Button
          data-testid="theme-toggle"
          color="inherit"
          onClick={() => setMode(mode === "dark" ? "light" : "dark")}
        >
          {mode === "dark" ? "Light" : "Dark"}
        </Button>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}

export function Page({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
    >
      <div className="page-head">
        <Typography variant="h5">{title}</Typography>
        <div className="actions">{actions}</div>
      </div>
      {children}
    </motion.div>
  );
}

export function Loading() {
  return (
    <div aria-busy="true">
      <Skeleton height={28} />
      <Skeleton height={28} />
      <Skeleton height={28} />
    </div>
  );
}

export function PageAlert({ testid, message }: { testid: string; message: string }) {
  return (
    <Alert severity="error" data-testid={testid} sx={{ mb: 2 }}>
      {message}
    </Alert>
  );
}

export function Empty({
  testid,
  message,
  onClear,
}: {
  testid: string;
  message: string;
  onClear?: () => void;
}) {
  return (
    <div className="empty" data-testid={testid}>
      <Typography>{message}</Typography>
      {onClear ? (
        <Button size="small" onClick={onClear}>
          Clear filters
        </Button>
      ) : null}
    </div>
  );
}

interface FieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  helper?: string;
  placeholder?: string;
}

export function Field({ id, label, value, onChange, error, helper, placeholder }: FieldProps) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        data-testid={id}
        className="control"
        value={value}
        placeholder={placeholder}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <span id={`${id}-error`} className="field-error">
          {error}
        </span>
      ) : helper ? (
        <span className="field-helper">{helper}</span>
      ) : null}
    </div>
  );
}

export function SelectField({
  id,
  label,
  value,
  onChange,
  options,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  error?: string;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        data-testid={id}
        className="control"
        value={value}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="" />
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error ? (
        <span id={`${id}-error`} className="field-error">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function Pager({
  testid,
  page,
  pageCount,
  onPage,
}: {
  testid: string;
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
}) {
  return (
    <div className="pager" data-testid={testid}>
      <Button size="small" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="pf-pagination-status">{`Page ${page}`}</span>
      <Button size="small" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </div>
  );
}

export function Details({ testid, rows }: { testid: string; rows: [string, ReactNode][] }) {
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

export function ConfirmDialog({
  open,
  title,
  message,
  testid,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  testid: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) {
      return;
    }
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="confirm"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <Typography variant="h6">{title}</Typography>
      <Typography variant="body2" sx={{ my: 1 }}>
        {message}
      </Typography>
      <div className="actions">
        <Button size="small" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          size="small"
          variant="contained"
          color="error"
          data-testid={testid}
          disabled={busy}
          onClick={onConfirm}
        >
          Delete
        </Button>
      </div>
    </dialog>
  );
}
