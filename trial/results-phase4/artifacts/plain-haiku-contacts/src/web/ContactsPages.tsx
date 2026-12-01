import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "./api";
import {
  DEFAULT_PAGE_SIZE,
  contactInputSchema,
  type Contact,
  type ContactPage,
} from "../shared/contacts";

const BASE = "/ui/contacts";

type Load<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; value: T };

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "something went wrong";
}

// ---------- list ----------

export function ContactsListPage() {
  const requested = Number(new URLSearchParams(window.location.search).get("page") ?? "1");
  const page = Number.isInteger(requested) && requested >= 1 ? requested : 1;
  const offset = (page - 1) * DEFAULT_PAGE_SIZE;
  const [state, setState] = useState<Load<ContactPage>>({ status: "loading" });

  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    api.list(DEFAULT_PAGE_SIZE, offset).then(
      (value) => {
        if (active) setState({ status: "ready", value });
      },
      (err: unknown) => {
        if (active) setState({ status: "error", message: errorText(err) });
      },
    );
    return () => {
      active = false;
    };
  }, [offset]);

  const loading = state.status === "loading";

  return (
    <section>
      <header className="page-header">
        <h1>Contacts</h1>
        <button
          type="button"
          data-testid="contacts-new"
          onClick={() => window.location.assign(`${BASE}/new`)}
        >
          New
        </button>
      </header>

      <div aria-busy={loading ? "true" : undefined}>
        {state.status === "loading" && <p className="muted">Loading…</p>}

        {state.status === "error" && (
          <div role="alert" className="alert" data-testid="contacts-alert">
            {state.message}
          </div>
        )}

        {state.status === "ready" && state.value.total === 0 && (
          <p className="muted" data-testid="contacts-empty">
            No contacts yet.
          </p>
        )}

        {state.status === "ready" && state.value.total > 0 && (
          <>
            <table data-testid="contacts-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                </tr>
              </thead>
              <tbody>
                {state.value.items.map((c) => (
                  <tr key={c.id} data-testid={`contacts-row-${c.id}`}>
                    <td>
                      <a href={`${BASE}/${c.id}`}>{c.name}</a>
                    </td>
                    <td>{c.email}</td>
                    <td>{c.phone ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <Pagination page={page} total={state.value.total} />
          </>
        )}
      </div>
    </section>
  );
}

function Pagination({ page, total }: { page: number; total: number }) {
  const lastPage = Math.max(1, Math.ceil(total / DEFAULT_PAGE_SIZE));
  const go = (target: number) => window.location.assign(`${BASE}?page=${target}`);
  return (
    <nav className="pagination" data-testid="contacts-pagination">
      <button type="button" disabled={page <= 1} onClick={() => go(page - 1)}>
        Previous
      </button>
      <span className="pf-pagination-status">Page {page}</span>
      <button type="button" disabled={page >= lastPage} onClick={() => go(page + 1)}>
        Next
      </button>
    </nav>
  );
}

// ---------- new ----------

type FieldName = "name" | "email" | "phone";
type FieldErrors = Partial<Record<FieldName, string>>;

export function ContactNewPage() {
  const [values, setValues] = useState({ name: "", email: "", phone: "" });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = contactInputSchema.safeParse(values);
    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key === "name" || key === "email" || key === "phone") {
          errors[key] ??= issue.message;
        }
      }
      setFieldErrors(errors);
      setFormError(null);
      return;
    }
    setFieldErrors({});
    setFormError(null);
    setSaving(true);
    try {
      const created = await api.create(parsed.data);
      window.location.assign(`${BASE}/${created.id}`);
    } catch (err) {
      setFormError(errorText(err));
      setSaving(false);
    }
  }

  return (
    <form noValidate onSubmit={submit} data-testid="contacts-form">
      <h1>New contact</h1>

      {formError && (
        <div role="alert" className="alert" data-testid="contacts-form-error">
          {formError}
        </div>
      )}

      <Field
        name="name"
        label="Name"
        type="text"
        value={values.name}
        error={fieldErrors.name}
        onChange={(name) => setValues({ ...values, name })}
      />
      <Field
        name="email"
        label="Email"
        type="email"
        value={values.email}
        error={fieldErrors.email}
        onChange={(email) => setValues({ ...values, email })}
      />
      <Field
        name="phone"
        label="Phone"
        type="text"
        value={values.phone}
        error={fieldErrors.phone}
        onChange={(phone) => setValues({ ...values, phone })}
      />

      <div className="actions">
        <button type="submit" data-testid="contacts-submit" disabled={saving}>
          Create
        </button>
        <a href={BASE}>Cancel</a>
      </div>
    </form>
  );
}

function Field(props: {
  name: FieldName;
  label: string;
  type: string;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const id = `contacts-field-${props.name}`;
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <input
        id={id}
        data-testid={id}
        type={props.type}
        value={props.value}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error ? `${id}-error` : undefined}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.error && (
        <span id={`${id}-error`} className="field-error">
          {props.error}
        </span>
      )}
    </div>
  );
}

// ---------- detail ----------

export function ContactDetailPage({ id }: { id: string }) {
  const [state, setState] = useState<Load<Contact>>({ status: "loading" });
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    api.get(id).then(
      (value) => {
        if (active) setState({ status: "ready", value });
      },
      (err: unknown) => {
        if (active) setState({ status: "error", message: errorText(err) });
      },
    );
    return () => {
      active = false;
    };
  }, [id]);

  async function confirmDelete() {
    try {
      await api.remove(id);
      window.location.assign(BASE);
    } catch (err) {
      dialogRef.current?.close();
      setDeleteError(errorText(err));
    }
  }

  const loading = state.status === "loading";

  return (
    <section>
      <header className="page-header">
        <h1>Contact</h1>
      </header>

      <div aria-busy={loading ? "true" : undefined}>
        {state.status === "loading" && <p className="muted">Loading…</p>}

        {state.status === "error" && (
          <div role="alert" className="alert" data-testid="contacts-alert">
            {state.message}
          </div>
        )}

        {state.status === "ready" && (
          <>
            {deleteError && (
              <div role="alert" className="alert" data-testid="contacts-alert">
                {deleteError}
              </div>
            )}
            <dl data-testid="contacts-detail">
              <dt>Id</dt>
              <dd>{state.value.id}</dd>
              <dt>Name</dt>
              <dd>{state.value.name}</dd>
              <dt>Email</dt>
              <dd>{state.value.email}</dd>
              <dt>Phone</dt>
              <dd>{state.value.phone ?? ""}</dd>
            </dl>

            <div className="actions">
              <button
                type="button"
                data-testid="contacts-delete"
                onClick={() => dialogRef.current?.showModal()}
              >
                Delete
              </button>
              <a href={BASE}>Back to list</a>
            </div>

            <dialog ref={dialogRef} className="confirm" aria-labelledby="contacts-delete-title">
              <h2 id="contacts-delete-title">Delete this contact?</h2>
              <p>This cannot be undone.</p>
              <div className="actions">
                <button type="button" onClick={() => dialogRef.current?.close()}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="danger"
                  data-testid="contacts-confirm-delete"
                  onClick={() => void confirmDelete()}
                >
                  Delete
                </button>
              </div>
            </dialog>
          </>
        )}
      </div>
    </section>
  );
}
