import { useState } from "react";
import { Button, ConfirmDialog } from "panel-frame-ui";

/** The Delete button and its confirm dialog; only the dialog's Delete button deletes. */
export function DeleteButton({
  path,
  title,
  busy,
  onConfirm,
}: {
  path: string;
  title: string;
  busy: boolean;
  onConfirm: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="danger" data-testid={`${path}-delete`} onClick={() => setOpen(true)} disabled={busy}>
        Delete
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        description="This can't be undone."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmDisabled={busy}
        confirmButtonProps={{ "data-testid": `${path}-confirm-delete` }}
        onConfirm={() => {
          setOpen(false);
          onConfirm();
        }}
      />
    </>
  );
}
