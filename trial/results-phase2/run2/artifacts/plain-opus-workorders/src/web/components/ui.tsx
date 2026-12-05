import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { motion } from "motion/react";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 active:scale-[0.97] cursor-pointer",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:brightness-110 shadow-sm",
        destructive: "bg-destructive text-white hover:brightness-110 shadow-sm",
        outline: "border border-input bg-transparent hover:bg-muted",
        secondary: "bg-muted text-foreground hover:brightness-125",
        ghost: "hover:bg-muted",
      },
      size: { default: "h-8 px-3", sm: "h-7 px-2 text-[11px]", icon: "h-8 w-8" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export function Button({
  className,
  variant,
  size,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

const controlBase =
  "w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-destructive/40";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(controlBase, "h-8", className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(controlBase, "min-h-24 py-1.5", className)} {...props} />;
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(controlBase, "h-8 pr-6", className)} {...props} />;
}

export function Label({ htmlFor, children, className }: { htmlFor: string; children: ReactNode; className?: string }) {
  return (
    <label htmlFor={htmlFor} className={cn("text-xs font-medium text-muted-foreground", className)}>
      {children}
    </label>
  );
}

export function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <motion.p
          initial={{ opacity: 0, y: -3 }}
          animate={{ opacity: 1, y: 0 }}
          id={`${id}-error`}
          className="text-xs text-destructive"
        >
          {error}
        </motion.p>
      ) : null}
    </div>
  );
}

export function Alert({ testId, children, tone = "error" }: { testId: string; children: ReactNode; tone?: "error" | "info" }) {
  return (
    <motion.div
      role="alert"
      data-testid={testId}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "rounded-md border px-3 py-2 text-sm",
        tone === "error"
          ? "border-destructive/40 bg-destructive-surface text-destructive"
          : "border-border bg-muted text-foreground",
      )}
    >
      {children}
    </motion.div>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-lg border border-border bg-card shadow-sm", className)}>{children}</div>;
}

export function Skeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-2 p-1">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-7 animate-pulse rounded bg-muted" style={{ animationDelay: `${i * 80}ms` }} />
      ))}
    </div>
  );
}

const STATUS_TONE: Record<string, string> = {
  reported: "bg-sky-500/15 text-sky-500",
  assigned: "bg-violet-500/15 text-violet-400",
  "in-progress": "bg-amber-500/15 text-amber-500",
  "on-hold": "bg-orange-500/15 text-orange-500",
  done: "bg-emerald-500/15 text-emerald-500",
  cancelled: "bg-zinc-500/15 text-zinc-400",
  low: "bg-zinc-500/15 text-zinc-400",
  normal: "bg-sky-500/15 text-sky-500",
  urgent: "bg-red-500/15 text-red-500",
};

export function Badge({ value }: { value: string }) {
  return (
    <span className={cn("inline-block rounded px-1.5 py-0.5 text-[11px] font-medium", STATUS_TONE[value] ?? "bg-muted")}>{value}</span>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function DataTable({ testId, headers, children }: { testId: string; headers: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table data-testid={testId} className="w-full border-collapse text-sm">
        <thead className="bg-muted/60">
          <tr>
            {headers.map((h) => (
              <th key={h} className="whitespace-nowrap px-2.5 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Row({ testId, children, index = 0 }: { testId: string; children: ReactNode; index?: number }) {
  return (
    <motion.tr
      data-testid={testId}
      initial={{ opacity: 0, x: -4 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: Math.min(index, 12) * 0.015, duration: 0.15 }}
      className="border-t border-border hover:bg-muted/50"
    >
      {children}
    </motion.tr>
  );
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cn("px-2.5 py-1.5 align-top", className)}>{children}</td>;
}

export function DetailList({ testId, items }: { testId: string; items: [string, ReactNode][] }) {
  return (
    <dl data-testid={testId} className="grid grid-cols-[minmax(7rem,max-content)_1fr] gap-x-4 gap-y-1.5 text-sm">
      {items.map(([k, v]) => [
        <dt key={`${k}-t`} className="text-muted-foreground">
          {k}
        </dt>,
        <dd key={`${k}-d`} className="min-w-0 break-words">
          {v}
        </dd>,
      ])}
    </dl>
  );
}

export function Pagination({ testId, page, hasNext, onPage }: { testId: string; page: number; hasNext: boolean; onPage: (p: number) => void }) {
  return (
    <nav data-testid={testId} aria-label="Pagination" className="mt-3 flex items-center justify-end gap-2">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="pf-pagination-status text-xs text-muted-foreground">Page {page}</span>
      <Button variant="outline" size="sm" disabled={!hasNext} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmTestId,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmTestId: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto w-[min(26rem,92vw)] rounded-lg border border-border bg-card p-0 text-foreground shadow-2xl"
    >
      {open ? (
        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="p-4">
          <h2 className="mb-1 text-base font-semibold">{title}</h2>
          <p className="mb-4 text-sm text-muted-foreground">{message}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="destructive" data-testid={confirmTestId} disabled={busy} onClick={onConfirm}>
              Delete
            </Button>
          </div>
        </motion.div>
      ) : null}
    </dialog>
  );
}

export function Page({ children }: { children: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: "easeOut" }}>
      {children}
    </motion.div>
  );
}
