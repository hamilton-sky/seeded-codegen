import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, Card, ConfirmDialog, DescriptionList, PageHeader } from "panel-frame-ui";
import type { Contact } from "../../shared/contacts.ts";
import { api } from "../api.ts";
import { navigate } from "../router.tsx";
import { Loading } from "./common.tsx";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; contact: Contact };

export function ContactDetail({ id }: { id: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    api<Contact>(`/contacts/${encodeURIComponent(id)}`)
      .then((contact) => !cancelled && setState({ status: "ready", contact }))
      .catch((e: Error) => !cancelled && setState({ status: "error", message: e.message }));
    return () => {
      cancelled = true;
    };
  }, [id]);

  // ConfirmDialog's confirm button takes no props; tag it after render.
  useLayoutEffect(() => {
    const buttons = dialogRef.current?.querySelectorAll(".pf-dialog-actions button");
    const confirm = buttons?.[buttons.length - 1];
    confirm?.setAttribute("data-testid", "contacts-confirm-delete");
  });

  async function onDelete() {
    setDeleting(true);
    setActionError(null);
    try {
      await api(`/contacts/${encodeURIComponent(id)}`, { method: "DELETE" });
      setConfirmOpen(false);
      navigate("/contacts");
    } catch (e) {
      setConfirmOpen(false);
      setDeleting(false);
      setActionError((e as Error).message);
    }
  }

  if (state.status === "loading") {
    return (
      <div className="app-stack">
        <PageHeader title="Contact" />
        <Loading />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="app-stack">
        <PageHeader title="Contact" />
        <Alert tone="error" data-testid="contacts-alert">
          {state.message}
        </Alert>
      </div>
    );
  }

  const c = state.contact;
  return (
    <div className="app-stack">
      <PageHeader
        title={c.name}
        actions={
          <Button variant="danger" data-testid="contacts-delete" onClick={() => setConfirmOpen(true)}>
            Delete
          </Button>
        }
      />
      {actionError ? (
        <Alert tone="error" data-testid="contacts-alert">
          {actionError}
        </Alert>
      ) : null}
      <Card>
        <DescriptionList
          data-testid="contacts-detail"
          items={[
            { label: "Id", value: c.id },
            { label: "Name", value: c.name },
            { label: "Email", value: c.email },
            { label: "Phone", value: c.phone ?? "" },
          ]}
        />
      </Card>
      <div ref={dialogRef}>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Delete contact?"
          description={`${c.name} will be removed from your address book.`}
          confirmLabel="Delete"
          confirmDisabled={deleting}
          onConfirm={onDelete}
        />
      </div>
    </div>
  );
}
