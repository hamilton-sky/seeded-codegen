import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, ConfirmDialog, DescriptionList, PageHeader } from "panel-frame-ui";
import { bookFields, type Book } from "../../shared/books.ts";
import { api, errorMessage } from "../api.ts";
import { Loading } from "../components/Loading.tsx";
import { fieldLabel, showValue } from "../labels.ts";
import { navigate } from "../router.ts";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; book: Book };

export function BookDetail({ id }: { id: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [alert, setAlert] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const dialogWrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    api<Book>("GET", `/books/${encodeURIComponent(id)}`)
      .then((book) => !cancelled && setState({ status: "ready", book }))
      .catch((err) => !cancelled && setState({ status: "error", message: errorMessage(err) }));
    return () => {
      cancelled = true;
    };
  }, [id]);

  // ConfirmDialog's confirm button takes no props: tag it after render.
  useLayoutEffect(() => {
    const buttons = dialogWrap.current?.querySelectorAll(".pf-dialog-actions button");
    const confirm = buttons?.[buttons.length - 1];
    confirm?.setAttribute("data-testid", "books-confirm-delete");
  });

  async function remove() {
    setDeleting(true);
    try {
      await api<void>("DELETE", `/books/${encodeURIComponent(id)}`);
      setConfirmOpen(false);
      navigate("/books");
    } catch (err) {
      setConfirmOpen(false);
      setAlert(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  if (state.status === "loading") {
    return (
      <div className="page-stack">
        <PageHeader title="Book" />
        <Loading label="Loading book" />
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="page-stack">
        <PageHeader title="Book" />
        <Alert tone="error" data-testid="books-alert">
          {state.message}
        </Alert>
      </div>
    );
  }

  const { book } = state;
  const items = [
    { label: "Id", value: book.id },
    ...bookFields.map((field) => ({ label: fieldLabel(field), value: showValue(book[field]) })),
  ];

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Book"
        title={book.title}
        description={`by ${book.author}`}
        actions={
          <div className="inline-actions">
            <Button data-testid="books-edit" variant="secondary" onClick={() => navigate(`/books/${encodeURIComponent(id)}/edit`)}>
              Edit
            </Button>
            <Button data-testid="books-delete" variant="danger" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </div>
        }
      />
      {alert ? (
        <Alert tone="error" data-testid="books-alert">
          {alert}
        </Alert>
      ) : null}
      <DescriptionList data-testid="books-detail" items={items} />
      <div ref={dialogWrap}>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Delete this book?"
          description={`"${book.title}" will be removed from the catalog.`}
          confirmLabel="Delete"
          confirmDisabled={deleting}
          onConfirm={remove}
        />
      </div>
    </div>
  );
}
