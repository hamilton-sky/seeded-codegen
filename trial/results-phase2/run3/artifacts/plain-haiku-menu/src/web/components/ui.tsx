import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { type ButtonHTMLAttributes, type ReactNode } from "react";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-all duration-150 hover:-translate-y-px active:translate-y-0 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-sm hover:opacity-90",
        outline: "border border-border bg-card text-foreground shadow-sm hover:bg-muted",
        ghost: "text-foreground hover:bg-muted",
        destructive: "bg-destructive text-destructive-foreground shadow-sm hover:opacity-90",
      },
      size: {
        sm: "h-8 px-3",
        md: "h-10 px-4",
      },
    },
    defaultVariants: { variant: "default", size: "md" },
  },
);

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export const inputClass =
  "h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground shadow-sm transition-shadow focus:outline-none focus:ring-2 focus:ring-ring aria-[invalid=true]:border-destructive";

export function Alert({ testid, children }: { testid: string; children: ReactNode }) {
  return (
    <div
      role="alert"
      data-testid={testid}
      className="rounded-lg border border-destructive/40 bg-destructive-soft px-4 py-3 text-sm text-destructive"
    >
      {children}
    </div>
  );
}

export function Busy() {
  return <div aria-busy="true" className="h-40 animate-pulse rounded-xl border border-border bg-muted/60" />;
}
