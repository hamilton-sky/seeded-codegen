import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { motion } from "motion/react";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-xs font-medium transition-all duration-150 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-sm hover:brightness-110",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        outline: "border border-border bg-card hover:bg-muted",
        ghost: "hover:bg-muted text-muted-foreground hover:text-foreground",
        destructive: "bg-destructive text-white shadow-sm hover:brightness-110",
      },
      size: {
        default: "h-8 px-3",
        sm: "h-7 px-2.5",
        xs: "h-6 px-2 text-[11px]",
        icon: "h-8 w-8",
      },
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
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

const control =
  "w-full rounded-md border border-input bg-background/60 px-2.5 text-xs text-foreground shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:border-ring aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-destructive/30 disabled:opacity-60";

export function Input({ className, type = "text", ...props }: ComponentProps<"input">) {
  return <input type={type} className={cn(control, "h-8", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(control, "min-h-24 py-2 leading-relaxed", className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(control, "h-8 pr-6", className)} {...props} />;
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label className={cn("text-[11px] font-medium uppercase tracking-wide text-muted-foreground", className)} {...props} />;
}

export function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <motion.p
          id={`${id}-error`}
          initial={{ opacity: 0, y: -3 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-xs text-destructive"
        >
          {error}
        </motion.p>
      ) : null}
    </div>
  );
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("rounded-lg border border-border bg-card shadow-sm", className)} {...props} />;
}

export function Alert({ className, children, ...props }: ComponentProps<"div">) {
  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive",
        className,
      )}
      {...props}
    >
      <span aria-hidden className="mt-px font-bold">!</span>
      <span>{children}</span>
    </div>
  );
}

const tones: Record<string, string> = {
  reported: "bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-sky-500/30",
  assigned: "bg-violet-500/15 text-violet-700 dark:text-violet-300 ring-violet-500/30",
  "in-progress": "bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-amber-500/30",
  "on-hold": "bg-orange-500/15 text-orange-700 dark:text-orange-300 ring-orange-500/30",
  done: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-emerald-500/30",
  cancelled: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400 ring-zinc-500/30",
  low: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-300 ring-zinc-500/30",
  normal: "bg-blue-500/15 text-blue-700 dark:text-blue-300 ring-blue-500/30",
  urgent: "bg-red-500/15 text-red-700 dark:text-red-300 ring-red-500/30",
};

export function Badge({ value, className }: { value: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset",
        tones[value] ?? "bg-muted text-muted-foreground ring-border",
        className,
      )}
    >
      {value}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded bg-muted", className)} />;
}

export function LoadingBlock({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="grid gap-2 rounded-lg border border-border bg-card p-3">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-6" />
      ))}
    </div>
  );
}

export function TableShell({ children, ...props }: ComponentProps<"div">) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-sm" {...props}>
      <table className="w-full border-collapse text-xs [&_th]:h-8 [&_th]:whitespace-nowrap [&_th]:border-b [&_th]:border-border [&_th]:bg-muted/50 [&_th]:px-3 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted-foreground [&_td]:border-b [&_td]:border-border/60 [&_td]:px-3 [&_td]:py-1.5 [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-muted/40 [&_tbody_tr:last-child_td]:border-b-0">
        {children}
      </table>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {subtitle ? <p className="text-xs text-muted-foreground">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({ title, children, ...props }: ComponentProps<"div"> & { title: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      className="grid place-items-center gap-2 rounded-lg border border-dashed border-border bg-card/50 px-6 py-12 text-center"
      {...(props as object)}
    >
      <p className="text-sm font-medium">{title}</p>
      {children}
    </motion.div>
  );
}

export function Pagination({ page, pageCount, onPage, ...props }: ComponentProps<"nav"> & { page: number; pageCount: number; onPage: (p: number) => void }) {
  return (
    <nav aria-label="Pagination" className="mt-3 flex items-center justify-between gap-2" {...props}>
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="pf-pagination-status text-xs text-muted-foreground">
        Page {page} of {pageCount}
      </span>
      <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmTestId,
  pending,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmTestId: string;
  pending?: boolean;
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
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-[min(92vw,24rem)] rounded-lg border border-border bg-popover p-0 text-foreground shadow-2xl"
    >
      {open ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 30 }}
          className="grid gap-3 p-4"
        >
          <h2 className="text-sm font-semibold">{title}</h2>
          <div className="text-xs text-muted-foreground">{description}</div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Keep
            </Button>
            <Button variant="destructive" size="sm" data-testid={confirmTestId} disabled={pending} onClick={onConfirm}>
              Delete
            </Button>
          </div>
        </motion.div>
      ) : null}
    </dialog>
  );
}

export function DetailList({ items, ...props }: ComponentProps<"dl"> & { items: [string, ReactNode][] }) {
  return (
    <dl
      className="grid grid-cols-[minmax(7rem,max-content)_1fr] gap-x-6 gap-y-2 rounded-lg border border-border bg-card p-4 text-xs shadow-sm"
      {...props}
    >
      {items.map(([label, value]) => (
        <DetailPair key={label} label={label} value={value} />
      ))}
    </dl>
  );
}

function DetailPair({ label, value }: { label: string; value: ReactNode }) {
  return (
    <>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </>
  );
}

export function Time({ iso }: { iso: string | null }) {
  if (!iso) return null;
  return (
    <time dateTime={iso} title={new Date(iso).toLocaleString()} className="font-mono text-[11px]">
      {iso}
    </time>
  );
}
