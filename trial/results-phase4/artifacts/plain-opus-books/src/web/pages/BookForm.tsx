import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card, Form, PageHeader, TextField } from "panel-frame-ui";
import { bookFields, bookInput, type Book, type BookField } from "../../shared/books.ts";
import { api, errorMessage } from "../api.ts";
import { Loading } from "../components/Loading.tsx";
import { fieldLabel } from "../labels.ts";
import { navigate } from "../router.ts";

type Values = Record<BookField, string>;
type FieldErrors = Partial<Record<BookField, string>>;

const emptyValues: Values = { title: "", author: "", isbn: "", price: "" };

/** Keeps the typed text as it is; only a well-formed number becomes a number. */
function toNumber(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(trimmed)) return text;
  return Number(trimmed);
}

export function BookForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const [values, setValues] = useState<Values>(emptyValues);
  const [loadState, setLoadState] = useState<"loading" | "ready" | string>(editing ? "loading" : "ready");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) return;
    let cancelled = false;
    api<Book>("GET", `/books/${encodeURIComponent(id)}`)
      .then((book) => {
        if (cancelled) return;
        setValues({ title: book.title, author: book.author, isbn: book.isbn, price: String(book.price) });
        setLoadState("ready");
      })
      .catch((err) => !cancelled && setLoadState(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [editing, id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = bookInput.safeParse({
      title: values.title,
      author: values.author,
      isbn: values.isbn,
      price: toNumber(values.price),
    });
    if (!parsed.success) {
      const errors: FieldErrors = {};
      const other: string[] = [];
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (typeof field === "string" && (bookFields as readonly string[]).includes(field)) {
          errors[field as BookField] ??= issue.message;
        } else {
          other.push(issue.message);
        }
      }
      setFieldErrors(errors);
      if (other.length) setFormError(other.join("; "));
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      const saved = editing
        ? await api<Book>("PUT", `/books/${encodeURIComponent(id)}`, parsed.data)
        : await api<Book>("POST", "/books", parsed.data);
      navigate(`/books/${encodeURIComponent(saved.id)}`);
    } catch (err) {
      setFormError(errorMessage(err));
      setSaving(false);
    }
  }

  const title = editing ? "Edit book" : "New book";

  if (loadState === "loading") {
    return (
      <div className="page-stack">
        <PageHeader title={title} />
        <Loading label="Loading book" />
      </div>
    );
  }
  if (loadState !== "ready") {
    return (
      <div className="page-stack">
        <PageHeader title={title} />
        <Alert tone="error" data-testid="books-alert">
          {loadState}
        </Alert>
      </div>
    );
  }

  const set = (field: BookField) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));

  return (
    <div className="page-stack">
      <PageHeader title={title} />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={saving}
          error={formError ? <span data-testid="books-form-error">{formError}</span> : undefined}
          actions={
            <div className="inline-actions">
              <Button type="submit" data-testid="books-submit" disabled={saving}>
                {editing ? "Save" : "Create"}
              </Button>
              <Button
                variant="secondary"
                onClick={() => navigate(editing ? `/books/${encodeURIComponent(id)}` : "/books")}
              >
                Cancel
              </Button>
            </div>
          }
        >
          {bookFields.map((field) => (
            <TextField
              key={field}
              id={`books-field-${field}`}
              data-testid={`books-field-${field}`}
              label={fieldLabel(field)}
              name={field}
              type="text"
              inputMode={field === "price" ? "decimal" : undefined}
              value={values[field]}
              onChange={set(field)}
              error={fieldErrors[field]}
            />
          ))}
        </Form>
      </Card>
    </div>
  );
}
