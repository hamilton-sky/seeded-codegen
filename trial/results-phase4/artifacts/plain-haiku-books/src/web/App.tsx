import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { bookSchema } from "../shared/book.ts";
import type { Book } from "../shared/book.ts";
import { call, messageOf } from "./api.ts";

type FieldName = "title" | "author" | "isbn" | "price";
const fieldNames: FieldName[] = ["title", "author", "isbn", "price"];
const labels: Record<FieldName, string> = {
  title: "Title",
  author: "Author",
  isbn: "Isbn",
  price: "Price",
};

function go(url: string): void {
  window.location.assign(url);
}

function Alert({ testId, message }: { testId: string; message: string }): ReactNode {
  return (
    <div role="alert" data-testid={testId}>
      {message}
    </div>
  );
}

function Busy(): ReactNode {
  return <div aria-busy="true">Loading…</div>;
}

// Fetches a URL once per change of `url`; `url` null means nothing to fetch.
function useLoad<T>(url: string | null): { loading: boolean; data?: T; error?: string } {
  const [state, setState] = useState<{ loading: boolean; data?: T; error?: string }>({
    loading: url !== null,
  });
  useEffect(() => {
    if (url === null) return;
    let alive = true;
    setState({ loading: true });
    call<T>("GET", url).then(
      (data) => {
        if (alive) setState({ loading: false, data });
      },
      (err: unknown) => {
        if (alive) setState({ loading: false, error: messageOf(err) });
      },
    );
    return () => {
      alive = false;
    };
  }, [url]);
  return state;
}

function ListPage({ author }: { author: string }): ReactNode {
  const query = author ? `?${new URLSearchParams({ author })}` : "";
  const state = useLoad<Book[]>(`/books${query}`);
  const [draft, setDraft] = useState(author);

  function apply(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    go(`/ui/books${draft ? `?${new URLSearchParams({ author: draft })}` : ""}`);
  }

  return (
    <section>
      <h1>Books</h1>
      <button data-testid="books-new" onClick={() => go("/ui/books/new")}>
        New
      </button>
      <form onSubmit={apply}>
        <label htmlFor="books-filter-author">Author</label>{" "}
        <input
          id="books-filter-author"
          data-testid="books-filter-author"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />{" "}
        <button type="submit">Apply</button>
      </form>

      {state.loading && <Busy />}
      {state.error && <Alert testId="books-alert" message={state.error} />}
      {state.data && state.data.length === 0 && <p data-testid="books-empty">No books yet.</p>}
      {state.data && state.data.length > 0 && (
        <table data-testid="books-table">
          <thead>
            <tr>
              {fieldNames.map((f) => (
                <th key={f}>{labels[f]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {state.data.map((b) => (
              <tr key={b.id} data-testid={`books-row-${b.id}`}>
                <td>
                  <a href={`/ui/books/${b.id}`}>{b.title}</a>
                </td>
                <td>{b.author}</td>
                <td>{b.isbn}</td>
                <td>{String(b.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function DetailPage({ id }: { id: string }): ReactNode {
  const state = useLoad<Book>(`/books/${id}`);
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function remove(): Promise<void> {
    try {
      await call("DELETE", `/books/${id}`);
      go("/ui/books");
    } catch (err) {
      setConfirming(false);
      setActionError(messageOf(err));
    }
  }

  const book = state.data;
  return (
    <section>
      {state.loading && <Busy />}
      {state.error && <Alert testId="books-alert" message={state.error} />}
      {actionError && <Alert testId="books-alert" message={actionError} />}
      {book && (
        <>
          <h1>{book.title}</h1>
          <dl data-testid="books-detail">
            <dt>Id</dt>
            <dd>{book.id}</dd>
            <dt>Title</dt>
            <dd>{book.title}</dd>
            <dt>Author</dt>
            <dd>{book.author}</dd>
            <dt>Isbn</dt>
            <dd>{book.isbn}</dd>
            <dt>Price</dt>
            <dd>{String(book.price)}</dd>
          </dl>
          <button data-testid="books-edit" onClick={() => go(`/ui/books/${id}/edit`)}>
            Edit
          </button>{" "}
          <button data-testid="books-delete" onClick={() => setConfirming(true)}>
            Delete
          </button>
          {confirming && (
            <dialog open>
              <p>Delete this book?</p>
              <button data-testid="books-confirm-delete" onClick={() => void remove()}>
                Delete
              </button>{" "}
              <button onClick={() => setConfirming(false)}>Cancel</button>
            </dialog>
          )}
        </>
      )}
    </section>
  );
}

// The create and edit form. Values are checked with the shared schema before anything is sent.
function BookForm({ id, initial }: { id?: string; initial?: Book }): ReactNode {
  const mode = id === undefined ? "new" : "edit";
  const [values, setValues] = useState<Record<FieldName, string>>({
    title: initial?.title ?? "",
    author: initial?.author ?? "",
    isbn: initial?.isbn ?? "",
    price: initial ? String(initial.price) : "",
  });
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const priceText = values.price.trim();
    const parsed = bookSchema.safeParse({
      title: values.title,
      author: values.author,
      isbn: values.isbn,
      // An empty price is not a number (Number("") would be 0).
      price: priceText === "" ? Number.NaN : Number(priceText),
    });
    if (!parsed.success) {
      const errors: Partial<Record<FieldName, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0]) as FieldName;
        errors[field] ??= issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setFormError(null);
    try {
      const saved =
        mode === "new"
          ? await call<Book>("POST", "/books", parsed.data)
          : await call<Book>("PUT", `/books/${id}`, parsed.data);
      go(`/ui/books/${saved.id}`);
    } catch (err) {
      setFormError(messageOf(err));
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      {fieldNames.map((f) => {
        const error = fieldErrors[f];
        return (
          <div key={f}>
            <label htmlFor={`books-field-${f}`}>{labels[f]}</label>{" "}
            <input
              id={`books-field-${f}`}
              data-testid={`books-field-${f}`}
              type="text"
              value={values[f]}
              aria-invalid={error ? "true" : undefined}
              onChange={(e) => setValues({ ...values, [f]: e.target.value })}
            />
            {error && <div id={`books-field-${f}-error`}>{error}</div>}
          </div>
        );
      })}
      {formError && <Alert testId="books-form-error" message={formError} />}
      <button type="submit" data-testid="books-submit">
        {mode === "new" ? "Create" : "Save"}
      </button>
    </form>
  );
}

function NewPage(): ReactNode {
  return (
    <section>
      <h1>New book</h1>
      <BookForm />
    </section>
  );
}

function EditPage({ id }: { id: string }): ReactNode {
  const state = useLoad<Book>(`/books/${id}`);
  return (
    <section>
      <h1>Edit book</h1>
      {state.loading && <Busy />}
      {state.error && <Alert testId="books-alert" message={state.error} />}
      {state.data && <BookForm id={id} initial={state.data} />}
    </section>
  );
}

export function App(): ReactNode {
  const segments = window.location.pathname.replace(/^\/ui/, "").split("/").filter((s) => s.length > 0);
  const [root, id, sub] = segments;

  let page: ReactNode;
  if (segments.length === 0 || (segments.length === 1 && root === "books")) {
    const author = new URLSearchParams(window.location.search).get("author") ?? "";
    page = <ListPage key={author} author={author} />;
  } else if (root !== "books") {
    page = <Alert testId="books-alert" message="not found" />;
  } else if (segments.length === 2 && id === "new") {
    page = <NewPage />;
  } else if (segments.length === 2 && id !== undefined) {
    page = <DetailPage id={id} />;
  } else if (segments.length === 3 && id !== undefined && sub === "edit") {
    page = <EditPage id={id} />;
  } else {
    page = <Alert testId="books-alert" message="not found" />;
  }

  return (
    <main>
      <nav>
        <a href="/ui/books">Books</a>
      </nav>
      {page}
    </main>
  );
}
