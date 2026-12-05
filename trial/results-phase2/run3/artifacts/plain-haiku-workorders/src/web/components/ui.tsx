import { cva, type VariantProps } from 'class-variance-authority';
import {
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type LabelHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../lib/utils.ts';
import { navigate, withParams } from '../lib/router.tsx';

export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-[background-color,transform,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        outline: 'border border-border bg-card text-card-foreground hover:bg-muted',
        ghost: 'text-foreground hover:bg-muted',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
      },
      size: {
        default: 'h-8 px-3 text-sm',
        sm: 'h-6 px-2 text-xs',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

const controlClass =
  'w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive disabled:opacity-50';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(controlClass, 'h-8 py-1', className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(controlClass, 'min-h-20 py-1.5', className)} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(controlClass, 'h-8', className)} {...props}>
      {children}
    </select>
  );
}

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-xs font-medium text-muted-foreground', className)} {...props} />;
}

// A labelled control with its error message. The error id is "<control id>-error", as the UI contract asks.
export function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Alert({
  testId,
  tone = 'error',
  children,
}: {
  testId: string;
  tone?: 'error' | 'success';
  children: ReactNode;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      data-testid={testId}
      className={cn(
        'rounded-md border px-3 py-2 text-sm',
        tone === 'error' ? 'border-destructive/50 bg-destructive/10 text-destructive' : 'border-success/50 bg-success/10 text-success',
      )}
    >
      {children}
    </div>
  );
}

export function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn('inline-flex items-center rounded-md border border-border bg-muted px-1.5 py-0.5 text-xs font-medium', className)}
      {...props}
    />
  );
}

export function Loading({ testId }: { testId?: string }) {
  return (
    <div aria-busy="true" data-testid={testId} className="space-y-2 py-2">
      <div className="h-7 animate-pulse rounded bg-muted" />
      <div className="h-7 animate-pulse rounded bg-muted" />
      <div className="h-7 animate-pulse rounded bg-muted" />
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmTestId,
  pending,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmTestId: string;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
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
      className="w-[min(92vw,26rem)] rounded-lg border border-border bg-card p-4 text-card-foreground shadow-lg"
    >
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mt-1 text-muted-foreground">{message}</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="destructive" data-testid={confirmTestId} disabled={pending} onClick={onConfirm}>
          Delete
        </Button>
      </div>
    </dialog>
  );
}

export function Pager({ testId, page, pageSize, total }: { testId: string; page: number; pageSize: number; total: number }) {
  const go = (target: number) => navigate(withParams({ page: target <= 1 ? null : String(target) }));
  return (
    <nav data-testid={testId} aria-label="Pagination" className="flex items-center justify-between gap-2 pt-2">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => go(page - 1)}>
        Previous
      </Button>
      <span className="pf-pagination-status text-xs text-muted-foreground">Page {page}</span>
      <Button variant="outline" size="sm" disabled={page * pageSize >= total} onClick={() => go(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

export function EmptyState({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-muted-foreground">
      {children}
    </div>
  );
}
