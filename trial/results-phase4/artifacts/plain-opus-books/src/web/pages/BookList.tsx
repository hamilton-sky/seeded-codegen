import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, EmptyState, FilterBar, PageHeader, TextField, type TableColumn } from "panel-frame-ui";
import type { Book } from "../../shared/books.ts";
import { api, errorMessage } from "../api.ts";
import { Loading } from "../components/Loading.tsx";
import { RowTable } from "../components/RowTable.tsx";
import { fieldLabel, showValue } from "../labels.ts";
import { BASE, linkClick, navigate } from "../router.ts";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; rows: Book[] };

const columns: TableColumn<Book>[] = [
  {
    key: "title",
    header: fieldLabel("title"),
    cell: (book) => (
      <a href={`${BASE}/books/${encodeURIComponent(book.id)}`} onClick={linkClick(`/books/${encodeURIComponent(book.id)}`)}>
        {book.title}
      </a>
    ),
  },
  { key: "author", header: fieldLabel("author") },
  { key: "isbn", header: fieldLabel("isbn") },
  { key: "price", header: fieldLabel("price"), align: "end", cell: (book) => showValue(book.price) },
];

export function BookList({ search }: { search: string }) {
  const author = new URLSearchParams(search).get("author") ?? "";
  const [authorInput, setAuthorInput] = useState(author);
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => setAuthorInput(author), [author]);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    const query = author ? `?author=${encodeURIComponent(author)}` : "";
    api<Book[]>("GET", `/books${query}`)
      .then((rows) => !cancelled && setState({ status: "ready", rows }))
      .catch((err) => !cancelled && setState({ status: "error", message: errorMessage(err) }));
    return () => {
      cancelled = true;
    };
  }, [author]);

  function applyFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = authorInput;
    navigate(value ? `/books?author=${encodeURIComponent(value)}` : "/books");
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Books"
        description="The bookstore's catalog."
        actions={
          <Button data-testid="books-new" onClick={() => navigate("/books/new")}>
            New
          </Button>
        }
      />
      <FilterBar label="Filter books" onSubmit={applyFilter} actions={<Button type="submit">Apply</Button>}>
        <TextField
          id="books-filter-author"
          data-testid="books-filter-author"
          label={fieldLabel("author")}
          name="author"
          type="text"
          value={authorInput}
          onChange={(event) => setAuthorInput(event.target.value)}
        />
      </FilterBar>
      {state.status === "loading" ? <Loading label="Loading books" /> : null}
      {state.status === "error" ? (
        <Alert tone="error" data-testid="books-alert">
          {state.message}
        </Alert>
      ) : null}
      {state.status === "ready" && state.rows.length === 0 ? (
        <div data-testid="books-empty">
          <EmptyState
            title={author ? `No books by ${author}.` : "No books yet."}
            description={author ? "Try another author, or clear the filter." : "Add the first book to the catalog."}
          />
        </div>
      ) : null}
      {state.status === "ready" && state.rows.length > 0 ? (
        <RowTable path="books" caption="Books" columns={columns} rows={state.rows} />
      ) : null}
    </div>
  );
}
