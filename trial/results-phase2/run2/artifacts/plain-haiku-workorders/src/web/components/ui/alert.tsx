import type { HTMLAttributes } from "react";
import { cn } from "../../lib/cn.ts";

export function Alert({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="alert"
      className={cn(
        "anim-rise rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
