import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { motion, AnimatePresence } from "motion/react";
import { Link } from "../lib/router.tsx";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

const buttonVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:opacity-90",
        outline: "border border-border bg-card hover:bg-accent",
        ghost: "hover:bg-accent",
        destructive: "bg-danger text-danger-foreground hover:opacity-90",
      },
      size: {
        sm: "h-7 px-2 text-xs",
        default: "h-8 px-3 text-[13px]",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), "active:scale-[0.97]", className)} {...props} />;
}

export function LinkButton({
  to,
  variant,
  size,
  className,
  children,
  ...rest
}: { to: string; className?: string; children: ReactNode; "data-testid"?: string } & VariantProps<typeof buttonVariants>) {
  return (
    <Link to={to} className={cn(buttonVariants({ variant, size }), className)} {...rest}>
      {children}
    </Link>
  );
}

const controlClass =
  "w-full rounded-md border border-border bg-card px-2.5 text-[13px] text-foreground outline-none transition-colors placeholder:text-muted focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-danger";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(controlClass, "h-8", className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(controlClass, "min-h-20 py-1.5", className)} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(controlClass, "h-8", className)} {...props}>
      {children}
    </select>
  );
}

export function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs font-medium text-muted">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Alert({ children, "data-testid": testId }: { children: ReactNode; "data-testid"?: string }) {
  return (
    <motion.div
      role="alert"
      data-testid={testId}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-[13px] text-danger"
    >
      {children}
    </motion.div>
  );
}

export function Loading() {
  return (
    <div aria-busy="true" className="grid gap-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-8 animate-pulse rounded-md bg-accent" />
      ))}
    </div>
  );
}

export function PageHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
      {action}
    </div>
  );
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("rounded-lg border border-border bg-card p-3", className)}>{children}</section>;
}

const badgeClass: Record<string, string> = {
  low: "border-border text-muted",
  normal: "border-primary/40 text-foreground",
  urgent: "border-danger/60 text-danger",
};

export function Badge({ value }: { value: string }) {
  return (
    <span className={cn("inline-block rounded border px-1.5 py-px text-[11px]", badgeClass[value] ?? "border-border")}>
      {value}
    </span>
  );
}

export function Table({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table data-testid={testId} className="w-full border-collapse text-left text-[13px]">
        {children}
      </table>
    </div>
  );
}

export function Th({ children }: { children: ReactNode }) {
  return <th className="border-b border-border px-2.5 py-1.5 text-xs font-medium text-muted">{children}</th>;
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cn("border-b border-border px-2.5 py-1.5 align-top", className)}>{children}</td>;
}

/** A native dialog opened with showModal(). It is open and visible while `open` is true. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  confirmTestId,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  confirmTestId: string;
  busy?: boolean;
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
      onClose={onCancel}
      className="m-auto w-full max-w-sm rounded-lg border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/60"
    >
      <AnimatePresence>
        {open ? (
          <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="grid gap-3 p-4">
            <h2 className="text-base font-semibold">{title}</h2>
            <p className="text-muted">{message}</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={onCancel}>
                Cancel
              </Button>
              <Button variant="destructive" data-testid={confirmTestId} disabled={busy} onClick={onConfirm}>
                {confirmLabel}
              </Button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </dialog>
  );
}
