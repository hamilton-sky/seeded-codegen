import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, Card, ConfirmDialog, DescriptionList, PageHeader } from "panel-frame-ui";
import type { Contact } from "../../shared/contacts.ts";
import { api } from "../api.ts";
import { Link, navigate } from "../router.tsx";
import { Loading } from "./Loading.tsx";

type State =
  | { status: "loading" }
  | { status: "missing"; message: string }
  | { status: "ready"; contact: Contact };

export function ContactDetail({ id }: { id: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [alert, setAlert] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    setAlert(null);
    api<Contact>(`/contacts/${encodeURIComponent(id)}`)
      .then((contact) => {
        if (!cancelled) setState({ status: "ready", contact });
      })
      .catch((error: Error) => {
        if (!cancelled) setState({ status: "missing", message: error.message });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  // ConfirmDialog's confirm button takes no props: tag it after render.
  useLayoutEffect(() => {
    const confirm = dialogRef.current?.querySelector(".pf-dialog-actions button:last-child");
    confirm?.setAttribute("data-testid", "contacts-confirm-delete");
  });

  async function remove() {
    setDeleting(true);
    try {
      await api<void>(`/contacts/${encodeURIComponent(id)}`, { method: "DELETE" });
      setConfirmOpen(false);
      navigate("/ui/contacts");
    } catch (error) {
      setConfirmOpen(false);
      setDeleting(false);
      setAlert((error as Error).message);
    }
  }

  if (state.status === "loading") {
    return (
      <div className="app-stack">
        <PageHeader title="Contact" />
        <Loading label="Loading contact" />
      </div>
    );
  }

  if (state.status === "missing") {
    return (
      <div className="app-stack">
        <PageHeader title="Contact" />
        <Alert tone="error" data-testid="contacts-alert">
          {state.message}
        </Alert>
        <div>
          <Link href="/ui/contacts">Back to contacts</Link>
        </div>
      </div>
    );
  }

  const { contact } = state;
  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link href="/ui/contacts">Contacts</Link>}
        title={contact.name}
        actions={
          <Button variant="danger" data-testid="contacts-delete" onClick={() => setConfirmOpen(true)} disabled={deleting}>
            Delete
          </Button>
        }
      />
      {alert ? (
        <Alert tone="error" data-testid="contacts-alert">
          {alert}
        </Alert>
      ) : null}
      <Card>
        <DescriptionList
          data-testid="contacts-detail"
          items={[
            { label: "Id", value: contact.id },
            { label: "Name", value: contact.name },
            { label: "Email", value: contact.email },
            { label: "Phone", value: contact.phone ?? "" },
          ]}
        />
      </Card>
      <div ref={dialogRef}>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Delete this contact?"
          description={`${contact.name} will be removed from the address book.`}
          confirmLabel="Delete"
          confirmDisabled={deleting}
          onConfirm={remove}
        />
      </div>
    </div>
  );
}
