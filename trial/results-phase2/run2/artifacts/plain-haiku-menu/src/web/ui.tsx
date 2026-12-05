import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { motion } from "motion/react";
import {
  Fragment,
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

const buttonVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-sm hover:opacity-90",
        outline: "border border-border bg-card text-foreground shadow-sm hover:bg-accent",
        ghost: "text-foreground hover:bg-accent",
        destructive: "bg-destructive text-destructive-foreground shadow-sm hover:opacity-90",
      },
      size: {
        default: "h-9 px-4",
        sm: "h-8 px-3 text-xs",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

const controlBase =
  "w-full rounded-md border border-border bg-card px-3 text-sm text-foreground shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive disabled:cursor-not-allowed disabled:opacity-50";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(controlBase, "h-9", className)} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(controlBase, "h-9", className)} {...props}>
      {children}
    </select>
  );
}

export function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-lg border border-border bg-card shadow-sm", className)} {...props} />;
}

export function Alert({
  testId,
  children,
  tone = "danger",
}: {
  testId: string;
  children: ReactNode;
  tone?: "danger" | "info";
}) {
  return (
    <div
      role="alert"
      data-testid={testId}
      className={cn(
        "rounded-md border px-4 py-3 text-sm",
        tone === "danger" ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-border bg-muted text-foreground",
      )}
    >
      {children}
    </div>
  );
}

export function Loading() {
  return (
    <div aria-busy="true" className="space-y-2 rounded-lg border border-border bg-card p-4">
      <div className="h-8 w-1/3 animate-pulse rounded bg-muted" />
      <div className="h-8 animate-pulse rounded bg-muted" />
      <div className="h-8 animate-pulse rounded bg-muted" />
    </div>
  );
}

export function Badge({ tone = "muted", children }: { tone?: "muted" | "danger"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
        tone === "danger" ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

export function PageFrame({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      className="space-y-6"
    >
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-serif text-3xl font-semibold tracking-tight">{title}</h1>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </header>
      {children}
    </motion.section>
  );
}

export function DataTable({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-sm">
      <table data-testid={testId} className="w-full text-left text-sm">
        {children}
      </table>
    </div>
  );
}

export const th = "px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground";
export const td = "px-4 py-2.5 align-middle";

export function DetailList({ testId, rows }: { testId: string; rows: [string, ReactNode][] }) {
  return (
    <dl
      data-testid={testId}
      className="grid grid-cols-[max-content_1fr] gap-x-8 gap-y-3 rounded-lg border border-border bg-card p-5 text-sm shadow-sm"
    >
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <dt className="font-medium text-muted-foreground">{label}</dt>
          <dd className="m-0">{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmTestId,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmTestId: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      className="w-[min(90vw,26rem)] rounded-lg border border-border bg-card p-0 text-foreground shadow-lg backdrop:bg-black/40"
    >
      <div className="space-y-4 p-6">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{message}</p>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="destructive" data-testid={confirmTestId} disabled={busy} onClick={onConfirm}>
            Delete
          </Button>
        </div>
      </div>
    </dialog>
  );
}
