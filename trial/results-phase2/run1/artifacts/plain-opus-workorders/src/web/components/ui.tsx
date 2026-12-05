import { cva, type VariantProps } from "class-variance-authority";
import { motion } from "motion/react";
import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn, label as toLabel } from "../lib/utils.ts";
import { Link } from "../lib/router.tsx";

export function LinkButton({ to, variant, size, className, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { to: string } & VariantProps<typeof buttonVariants>) {
  return <Link to={to} className={cn(buttonVariants({ variant, size }), className)} {...rest} />;
}

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[13px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 active:scale-[0.97] cursor-pointer",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-sm hover:brightness-110",
        secondary: "bg-muted text-foreground border border-border hover:bg-accent",
        outline: "border border-input bg-transparent hover:bg-accent",
        ghost: "hover:bg-accent text-foreground",
        destructive: "bg-destructive text-white hover:brightness-110",
      },
      size: { default: "h-8 px-3", sm: "h-7 px-2 text-xs", xs: "h-6 px-1.5 text-[11px]", icon: "h-8 w-8" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export function Button({ className, variant, size, type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

const control =
  "w-full rounded-md border border-input bg-card px-2.5 text-[13px] text-foreground shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-destructive/40 disabled:opacity-60";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(control, "h-8", className)} {...props} />;
}
export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(control, "min-h-24 py-2", className)} {...props} />;
}
export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(control, "h-8 pr-6", className)} {...props} />;
}

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("text-xs font-medium text-muted-foreground", className)} {...props} />;
}

export function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
      {error ? (
        <motion.p initial={{ opacity: 0, y: -2 }} animate={{ opacity: 1, y: 0 }} id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </motion.p>
      ) : null}
    </div>
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-lg border border-border bg-card shadow-[var(--shadow)]", className)} {...props} />;
}

export function Alert({ testId, children, tone = "error" }: { testId: string; children: ReactNode; tone?: "error" | "info" }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      role="alert"
      data-testid={testId}
      className={cn(
        "rounded-md border px-3 py-2 text-[13px]",
        tone === "error" ? "border-destructive/40 bg-destructive-surface text-destructive" : "border-border bg-muted text-foreground",
      )}
    >
      {children}
    </motion.div>
  );
}

const badge = cva("inline-flex items-center rounded-full border px-1.5 py-px text-[11px] font-medium whitespace-nowrap", {
  variants: {
    tone: {
      neutral: "border-border bg-muted text-muted-foreground",
      blue: "border-primary/30 bg-primary/10 text-primary",
      green: "border-success/30 bg-success-surface text-success",
      amber: "border-warning/30 bg-warning-surface text-warning",
      red: "border-destructive/30 bg-destructive-surface text-destructive",
    },
  },
  defaultVariants: { tone: "neutral" },
});
export function Badge({ tone, children, className }: VariantProps<typeof badge> & { children: ReactNode; className?: string }) {
  return <span className={cn(badge({ tone }), className)}>{children}</span>;
}

export const STATUS_TONE = { reported: "neutral", assigned: "blue", "in-progress": "amber", "on-hold": "red", done: "green", cancelled: "neutral" } as const;
export const PRIORITY_TONE = { low: "neutral", normal: "blue", urgent: "red" } as const;

export function Loading({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="grid gap-1.5">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton h-7 rounded-md" style={{ opacity: 1 - i * 0.12 }} />
      ))}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {subtitle ? <p className="text-xs text-muted-foreground">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
    </div>
  );
}

export function DataTable({ testId, headers, children }: { testId: string; headers: string[]; children: ReactNode }) {
  return (
    <Card className="overflow-x-auto" data-testid={testId}>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-border bg-muted/50 text-left">
            {headers.map((h) => (
              <th key={h} className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </Card>
  );
}

export function Row({ testId, index = 0, children }: { testId: string; index?: number; children: ReactNode }) {
  return (
    <motion.tr
      data-testid={testId}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay: Math.min(index, 12) * 0.015 }}
      className="border-b border-border last:border-0 hover:bg-accent/50 transition-colors"
    >
      {children}
    </motion.tr>
  );
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cn("px-2.5 py-1.5 align-middle", className)}>{children}</td>;
}

export function DescriptionList({ testId, items }: { testId: string; items: [string, ReactNode][] }) {
  return (
    <dl data-testid={testId} className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 text-[13px]">
      {items.flatMap(([k, v]) => [
        <dt key={k + "-t"} className="text-muted-foreground">
          {k}
        </dt>,
        <dd key={k + "-d"} className="min-w-0 break-words">
          {v}
        </dd>,
      ])}
    </dl>
  );
}

export function ConfirmDialog({ open, onCancel, onConfirm, title, body, testId, busy }: { open: boolean; onCancel: () => void; onConfirm: () => void; title: string; body: ReactNode; testId: string; busy?: boolean }) {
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
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="m-auto w-[min(92vw,400px)] rounded-lg border border-border bg-card p-0 text-foreground shadow-2xl"
    >
      {open ? (
        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.15 }} className="grid gap-3 p-4">
          <h2 className="text-base font-semibold">{title}</h2>
          <div className="text-[13px] text-muted-foreground">{body}</div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onCancel}>
              Cancel
            </Button>
            <Button variant="destructive" data-testid={testId} disabled={busy} onClick={onConfirm}>
              Delete
            </Button>
          </div>
        </motion.div>
      ) : null}
    </dialog>
  );
}

export function Pagination({ testId, page, pageCount, onPage }: { testId: string; page: number; pageCount: number; onPage: (p: number) => void }) {
  return (
    <nav data-testid={testId} aria-label="Pagination" className="mt-2 flex items-center justify-end gap-2">
      <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="pf-pagination-status text-xs text-muted-foreground" aria-live="polite">
        Page {page} of {Math.max(pageCount, 1)}
      </span>
      <Button variant="secondary" size="sm" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

export const fieldLabel = toLabel;

export function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono text-[12px]">{children}</span>;
}
