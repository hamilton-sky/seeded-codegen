import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { cva, type VariantProps } from "class-variance-authority";
import {
  forwardRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type LabelHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
} from "react";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[13px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] cursor-pointer",
  {
    variants: {
      variant: {
        default: "bg-accent text-accent-fg shadow-sm hover:brightness-110",
        outline: "border border-line bg-surface text-fg hover:bg-raised",
        ghost: "text-muted hover:bg-raised hover:text-fg",
        destructive: "bg-danger text-white shadow-sm hover:brightness-110 dark:text-[#1a0807]",
        subtle: "bg-raised text-fg hover:brightness-110 border border-line",
      },
      size: {
        default: "h-8 px-3",
        sm: "h-7 px-2.5 text-xs",
        icon: "h-8 w-8",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, type = "button", ...props },
  ref,
) {
  return <button ref={ref} type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
});

const control =
  "h-8 w-full rounded-md border border-line bg-background px-2.5 text-[13px] text-fg placeholder:text-muted/70 transition-colors focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent aria-[invalid=true]:border-danger aria-[invalid=true]:ring-danger/30";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...props },
  ref,
) {
  return <input ref={ref} className={cn(control, className)} {...props} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, ...props },
  ref,
) {
  return <select ref={ref} className={cn(control, "pr-7", className)} {...props} />;
});

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("text-xs font-medium text-muted", className)} {...props} />;
}

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("rounded-lg border border-line bg-surface shadow-panel", className)} {...props} />
  );
}

export function Alert({
  className,
  tone = "danger",
  ...props
}: HTMLAttributes<HTMLDivElement> & { tone?: "danger" | "warning" }) {
  return (
    <div
      role="alert"
      className={cn(
        "rounded-md border px-3 py-2 text-[13px]",
        tone === "danger"
          ? "border-danger/40 bg-danger-surface text-danger"
          : "border-warning/40 bg-warning-surface text-warning",
        className,
      )}
      {...props}
    />
  );
}

const badgeTone: Record<string, string> = {
  available: "bg-success-surface text-success border-success/30",
  delivered: "bg-success-surface text-success border-success/30",
  "on-route": "bg-accent/10 text-accent border-accent/30",
  "in-transit": "bg-accent/10 text-accent border-accent/30",
  loading: "bg-warning-surface text-warning border-warning/30",
  maintenance: "bg-warning-surface text-warning border-warning/30",
  refused: "bg-danger-surface text-danger border-danger/30",
  cancelled: "bg-raised text-muted border-line",
  planned: "bg-raised text-fg border-line",
  express: "bg-warning-surface text-warning border-warning/30",
};

export function Badge({ value }: { value: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-px text-[11px] font-medium",
        badgeTone[value] ?? "bg-raised text-muted border-line",
      )}
    >
      {value}
    </span>
  );
}

export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full border-collapse text-[13px]", className)} {...props} />
    </div>
  );
}

export function Th({ className, ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        "border-b border-line bg-raised/60 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-muted whitespace-nowrap",
        className,
      )}
      {...props}
    />
  );
}

export function Td({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("border-b border-line/70 px-3 py-1.5 whitespace-nowrap", className)} {...props} />;
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-2 p-3">
      <span className="sr-only">Loading…</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton h-6 rounded bg-raised" />
      ))}
    </div>
  );
}

export function PageHeader({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
