import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  FilterBar,
  Form,
  PageHeader,
  Skeleton,
  TextField,
} from "panel-frame-ui";
import { bookInputSchema, parsePriceText, type Book, type BookField } from "../shared/books.ts";
import { api, errorMessage } from "./api.ts";
import { Link, useRouter } from "./router.tsx";

const P = "books";
const BASE = "/ui/books";

const labels: Record<BookField, string> = {
  title: "Title",
  author: "Author",
  isbn: "Isbn",
  price: "Price",
};
const fields: BookField[] = ["title", "author", "isbn", "price"];

function show(book: Book, field: BookField): string {
  const v = book[field];
  return typeof v === "number" ? String(v) : v;
}

function Loading() {
  return (
    <div className="app-loading" aria-busy="true" aria-label="Loading">
      <Skeleton />
      <Skeleton />
      <Skeleton />
    </div>
  );
}

type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: T };

/* ------------------------------------------------------------------ list */

export function BooksList() {
  const { search, navigate } = useRouter();
  const params = new URLSearchParams(search);
  const author = params.get("author") ?? "";
  const [authorText, setAuthorText] = useState(author);
  const [load, setLoad] = useState<Load<Book[]>>({ state: "loading" });

  useEffect(() => setAuthorText(author), [author]);

  useEffect(() => {
    let live = true;
    setLoad({ state: "loading" });
    const url = author ? `/books?author=${encodeURIComponent(author)}` : "/books";
    api<Book[]>("GET", url).then(
      (data) => live && setLoad({ state: "ready", data }),
      (err) => live && setLoad({ state: "error", message: errorMessage(err) }),
    );
    return () => {
      live = false;
    };
  }, [author]);

  function applyFilter(event: FormEvent) {
    event.preventDefault();
    const q = authorText.trim() ? `?author=${encodeURIComponent(authorText)}` : "";
    navigate(`${BASE}${q}`);
  }

  return (
    <div className="app-stack">
      <PageHeader
        title="Books"
        description="The bookstore's catalog."
        actions={
          <Button data-testid={`${P}-new`} onClick={() => navigate(`${BASE}/new`)}>
            New
          </Button>
        }
      />
      <FilterBar label="Filter books" onSubmit={applyFilter} actions={<Button type="submit" variant="secondary">Apply</Button>}>
        <TextField
          id={`${P}-filter-author`}
          data-testid={`${P}-filter-author`}
          label="Author"
          type="text"
          value={authorText}
          onChange={(e) => setAuthorText(e.target.value)}
        />
      </FilterBar>
      {load.state === "loading" ? (
        <Loading />
      ) : load.state === "error" ? (
        <Alert tone="error" data-testid={`${P}-alert`}>
          {load.message}
        </Alert>
      ) : load.data.length === 0 ? (
        <div data-testid={`${P}-empty`}>
          <EmptyState
            title={author ? "No books by this author" : "No books yet"}
            description={author ? "Try another author, or clear the filter." : "Add the first book to the catalog."}
          />
        </div>
      ) : (
        <BooksTable rows={load.data} />
      )}
    </div>
  );
}

function BooksTable({ rows }: { rows: Book[] }) {
  return (
    <div className="pf-table-wrap">
      <table className="pf-table" data-testid={`${P}-table`}>
        <caption className="pf-visually-hidden">Books</caption>
        <thead>
          <tr>
            {fields.map((f) => (
              <th key={f} scope="col" data-align={f === "price" ? "end" : "start"}>
                {labels[f]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((book) => (
            <tr key={book.id} data-testid={`${P}-row-${book.id}`}>
              {fields.map((f, i) => (
                <td key={f} data-align={f === "price" ? "end" : "start"}>
                  {i === 0 ? <Link href={`${BASE}/${book.id}`}>{show(book, f)}</Link> : show(book, f)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------------------------------------------------------- detail */

export function BookDetail({ id }: { id: string }) {
  const { navigate } = useRouter();
  const [load, setLoad] = useState<Load<Book>>({ state: "loading" });
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const dialogWrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    setLoad({ state: "loading" });
    setActionError(null);
    api<Book>("GET", `/books/${encodeURIComponent(id)}`).then(
      (data) => live && setLoad({ state: "ready", data }),
      (err) => live && setLoad({ state: "error", message: errorMessage(err) }),
    );
    return () => {
      live = false;
    };
  }, [id]);

  // ConfirmDialog's confirm button takes no props: tag it after render.
  useEffect(() => {
    const buttons = dialogWrap.current?.querySelectorAll<HTMLButtonElement>(".pf-dialog-actions button");
    const confirm = buttons?.[buttons.length - 1];
    if (confirm) confirm.setAttribute("data-testid", `${P}-confirm-delete`);
  });

  async function doDelete() {
    setDeleting(true);
    try {
      await api<void>("DELETE", `/books/${encodeURIComponent(id)}`);
      setConfirmOpen(false);
      navigate(BASE);
    } catch (err) {
      setConfirmOpen(false);
      setActionError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  if (load.state === "loading") {
    return (
      <div className="app-stack">
        <PageHeader title="Book" />
        <Loading />
      </div>
    );
  }
  if (load.state === "error") {
    return (
      <div className="app-stack">
        <PageHeader title="Book" actions={<Link href={BASE}>Back to books</Link>} />
        <Alert tone="error" data-testid={`${P}-alert`}>
          {load.message}
        </Alert>
      </div>
    );
  }

  const book = load.data;
  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link href={BASE}>Books</Link>}
        title={book.title}
        actions={
          <div className="app-actions">
            <Button data-testid={`${P}-edit`} variant="secondary" onClick={() => navigate(`${BASE}/${book.id}/edit`)}>
              Edit
            </Button>
            <Button data-testid={`${P}-delete`} variant="danger" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </div>
        }
      />
      {actionError ? (
        <Alert tone="error" data-testid={`${P}-alert`}>
          {actionError}
        </Alert>
      ) : null}
      <DescriptionList
        data-testid={`${P}-detail`}
        items={[
          { label: "Id", value: book.id },
          ...fields.map((f) => ({ label: labels[f], value: show(book, f) })),
        ]}
      />
      <div ref={dialogWrap}>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Delete this book?"
          description={`"${book.title}" will be removed from the catalog.`}
          confirmLabel="Delete"
          confirmDisabled={deleting}
          onConfirm={doDelete}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ form */

type Values = Record<BookField, string>;
const emptyValues: Values = { title: "", author: "", isbn: "", price: "" };

export function BookFormPage({ id }: { id?: string }) {
  const [load, setLoad] = useState<Load<Values>>(id ? { state: "loading" } : { state: "ready", data: emptyValues });

  useEffect(() => {
    if (!id) {
      setLoad({ state: "ready", data: emptyValues });
      return;
    }
    let live = true;
    setLoad({ state: "loading" });
    api<Book>("GET", `/books/${encodeURIComponent(id)}`).then(
      (b) => live && setLoad({ state: "ready", data: { title: b.title, author: b.author, isbn: b.isbn, price: String(b.price) } }),
      (err) => live && setLoad({ state: "error", message: errorMessage(err) }),
    );
    return () => {
      live = false;
    };
  }, [id]);

  const title = id ? "Edit book" : "New book";
  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link href={BASE}>Books</Link>}
        title={title}
      />
      {load.state === "loading" ? (
        <Loading />
      ) : load.state === "error" ? (
        <Alert tone="error" data-testid={`${P}-alert`}>
          {load.message}
        </Alert>
      ) : (
        <BookForm key={id ?? "new"} id={id} initial={load.data} />
      )}
    </div>
  );
}

function BookForm({ id, initial }: { id?: string; initial: Values }) {
  const { navigate } = useRouter();
  const [values, setValues] = useState<Values>(initial);
  const [errors, setErrors] = useState<Partial<Record<BookField, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setFormError(null);
    const parsed = bookInputSchema.safeParse({
      title: values.title,
      author: values.author,
      isbn: values.isbn,
      price: parsePriceText(values.price),
    });
    if (!parsed.success) {
      const next: Partial<Record<BookField, string>> = {};
      let other: string | null = null;
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (typeof key === "string" && (fields as string[]).includes(key)) {
          next[key as BookField] ??= issue.message;
        } else {
          other ??= issue.message;
        }
      }
      setErrors(next);
      setFormError(other);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const saved = id
        ? await api<Book>("PUT", `/books/${encodeURIComponent(id)}`, parsed.data)
        : await api<Book>("POST", "/books", parsed.data);
      setBusy(false);
      navigate(`${BASE}/${saved.id}`);
    } catch (err) {
      setBusy(false);
      setFormError(errorMessage(err));
    }
  }

  function field(f: BookField) {
    return (
      <TextField
        key={f}
        id={`${P}-field-${f}`}
        data-testid={`${P}-field-${f}`}
        label={labels[f]}
        type="text"
        inputMode={f === "price" ? "decimal" : undefined}
        value={values[f]}
        error={errors[f]}
        onChange={(e) => {
          const v = e.target.value;
          setValues((old) => ({ ...old, [f]: v }));
        }}
      />
    );
  }

  return (
    <Form
      noValidate
      onSubmit={submit}
      busy={busy}
      actions={
        <>
          <Button type="submit" data-testid={`${P}-submit`} disabled={busy}>
            {id ? "Save" : "Create"}
          </Button>
          <Button variant="secondary" onClick={() => navigate(id ? `${BASE}/${id}` : BASE)}>
            Cancel
          </Button>
        </>
      }
    >
      {formError ? (
        <Alert tone="error" data-testid={`${P}-form-error`}>
          {formError}
        </Alert>
      ) : null}
      {fields.map(field)}
    </Form>
  );
}
