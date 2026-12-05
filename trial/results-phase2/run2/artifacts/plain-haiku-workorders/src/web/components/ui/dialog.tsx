import { useEffect, useRef } from "react";
import { motion } from "motion/react";
import { Button } from "./button.tsx";

// A native <dialog> opened with showModal(), so it is open and modal, with a confirm button.
export function ConfirmDialog({
  open,
  title,
  body,
  confirmTestId,
  confirmLabel = "Delete",
  busy = false,
  onConfirm,
  onDismiss,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmTestId: string;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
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
      onClose={onDismiss}
      className="w-[min(92vw,26rem)] rounded-lg border border-border bg-card p-0 text-card-foreground shadow-xl backdrop:bg-black/50"
    >
      {open ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.15 }}
          className="space-y-4 p-5"
        >
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{body}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onDismiss}>
              Cancel
            </Button>
            <Button variant="destructive" data-testid={confirmTestId} onClick={onConfirm} disabled={busy}>
              {confirmLabel}
            </Button>
          </div>
        </motion.div>
      ) : null}
    </dialog>
  );
}
