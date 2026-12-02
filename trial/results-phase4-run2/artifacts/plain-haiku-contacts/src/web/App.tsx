import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { ContactInput, type Contact, type ContactPage } from "../shared/contact.ts";

const PAGE_SIZE = 20;

type Load<T> = { status: "loading" } | { status: "ok"; value: T } | { status: "error"; message: string };

type ContactValues = { name: string; email: string; phone: string };
type FieldName = keyof ContactValues;

// ---- navigation: the router's navigate, without a full page load ----

const NavContext = createContext<(href: string) => void>(() => undefined);

function currentLocation(): string {
  return window.location.pathname + window.location.search;
}

export function App() {
  const [location, setLocation] = useState(currentLocation);

  const navigate = useCallback((href: string) => {
    window.history.pushState(null, "", href);
    setLocation(currentLocation());
  }, []);

  useEffect(() => {
    const onPop = () => setLocation(currentLocation());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  return (
    <NavContext.Provider value={navigate}>
      <div className="shell">
        <header className="topbar">
          <NavLink href="/ui/contacts">Contacts</NavLink>
        </header>
        <main>{renderRoute(new URL(location, window.location.origin))}</main>
      </div>
    </NavContext.Provider>
  );
}

function NavLink(props: { href: string; children: ReactNode }) {
  const navigate = useContext(NavContext);
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(props.href);
  };
  return (
    <a href={props.href} onClick={onClick}>
      {props.children}
    </a>
  );
}

function renderRoute(url: URL): ReactNode {
  const parts = url.pathname.replace(/^\/ui/, "").split("/").filter(Boolean);
  if (parts.length === 0 || (parts.length === 1 && parts[0] === "contacts")) {
    return <ContactList page={parsePage(url.searchParams.get("page"))} />;
  }
  if (parts[0] === "contacts" && parts.length === 2 && parts[1] === "new") {
    return <ContactNew />;
  }
  if (parts[0] === "contacts" && parts.length === 2) {
    return <ContactDetail key={parts[1]} id={parts[1]} />;
  }
  return <div role="alert" className="alert">not found</div>;
}

function parsePage(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

// ---- API helpers ----

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      body && typeof body === "object" && "error" in body && typeof body.error === "string"
        ? body.error
        : `request failed (${res.status})`;
    throw new Error(message);
  }
  return body as T;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "request failed";
}

// ---- the list page ----

function ContactList({ page }: { page: number }) {
  const navigate = useContext(NavContext);
  const [load, setLoad] = useState<Load<ContactPage>>({ status: "loading" });

  useEffect(() => {
    let active = true;
    setLoad({ status: "loading" });
    const offset = (page - 1) * PAGE_SIZE;
    fetchJson<ContactPage>(`/contacts?limit=${PAGE_SIZE}&offset=${offset}`)
      .then((value) => {
        if (active) setLoad({ status: "ok", value });
      })
      .catch((err: unknown) => {
        if (active) setLoad({ status: "error", message: errorText(err) });
      });
    return () => {
      active = false;
    };
  }, [page]);

  const pageHref = (n: number) => `/ui/contacts?page=${n}`;

  return (
    <section className="panel" aria-busy={load.status === "loading" ? "true" : undefined}>
      <div className="toolbar">
        <h1>Contacts</h1>
        <button type="button" data-testid="contacts-new" onClick={() => navigate("/ui/contacts/new")}>
          New
        </button>
      </div>

      {load.status === "loading" && <p>Loading…</p>}

      {load.status === "error" && (
        <div role="alert" className="alert" data-testid="contacts-alert">
          {load.message}
        </div>
      )}

      {load.status === "ok" && load.value.items.length === 0 && (
        <p data-testid="contacts-empty">No contacts.</p>
      )}

      {load.status === "ok" && load.value.items.length > 0 && (
        <table data-testid="contacts-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Phone</th>
            </tr>
          </thead>
          <tbody>
            {load.value.items.map((c) => (
              <tr key={c.id} data-testid={`contacts-row-${c.id}`}>
                <td>
                  <NavLink href={`/ui/contacts/${c.id}`}>{c.name}</NavLink>
                </td>
                <td>{c.email}</td>
                <td>{c.phone ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {load.status === "ok" && load.value.total > 0 && (
        <nav className="pagination" data-testid="contacts-pagination">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => navigate(pageHref(page - 1))}
          >
            Previous
          </button>
          <span className="pf-pagination-status">{`Page ${page}`}</span>
          <button
            type="button"
            disabled={page * PAGE_SIZE >= load.value.total}
            onClick={() => navigate(pageHref(page + 1))}
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
}

// ---- the form page (create) ----

function Field(props: {
  id: string;
  label: string;
  type: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="field">
      <label htmlFor={props.id}>{props.label}</label>
      <input
        id={props.id}
        data-testid={props.id}
        type={props.type}
        value={props.value}
        aria-invalid={props.error ? "true" : undefined}
        onChange={(e: ChangeEvent<HTMLInputElement>) => props.onChange(e.target.value)}
      />
      {props.error && (
        <div id={`${props.id}-error`} className="field-error">
          {props.error}
        </div>
      )}
    </div>
  );
}

function ContactNew() {
  const navigate = useContext(NavContext);
  const [values, setValues] = useState<ContactValues>({ name: "", email: "", phone: "" });
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (field: FieldName) => (value: string) => setValues((v) => ({ ...v, [field]: value }));

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = ContactInput.safeParse(values);
    if (!parsed.success) {
      const next: Partial<Record<FieldName, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key === "name" || key === "email" || key === "phone") next[key] ??= issue.message;
      }
      setErrors(next);
      setFormError(null);
      return;
    }

    setErrors({});
    setFormError(null);
    setSaving(true);
    try {
      const created = await fetchJson<Contact>("/contacts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      navigate(`/ui/contacts/${created.id}`);
    } catch (err) {
      setFormError(errorText(err));
      setSaving(false);
    }
  }

  return (
    <form className="panel" noValidate onSubmit={submit} data-testid="contacts-form">
      <h1>New contact</h1>
      <Field id="contacts-field-name" label="Name" type="text" value={values.name} error={errors.name} onChange={set("name")} />
      <Field id="contacts-field-email" label="Email" type="email" value={values.email} error={errors.email} onChange={set("email")} />
      <Field id="contacts-field-phone" label="Phone" type="text" value={values.phone} error={errors.phone} onChange={set("phone")} />

      {formError && (
        <div role="alert" className="alert" data-testid="contacts-form-error">
          {formError}
        </div>
      )}

      <div className="actions">
        <button type="submit" data-testid="contacts-submit" disabled={saving}>
          Create
        </button>
        <NavLink href="/ui/contacts">Cancel</NavLink>
      </div>
    </form>
  );
}

// ---- the detail page ----

function ContactDetail({ id }: { id: string }) {
  const navigate = useContext(NavContext);
  const [load, setLoad] = useState<Load<Contact>>({ status: "loading" });
  const [confirming, setConfirming] = useState(false);
  const [alertText, setAlertText] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchJson<Contact>(`/contacts/${encodeURIComponent(id)}`)
      .then((value) => {
        if (active) setLoad({ status: "ok", value });
      })
      .catch((err: unknown) => {
        if (active) setLoad({ status: "error", message: errorText(err) });
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function remove() {
    setConfirming(false);
    try {
      await fetchJson<null>(`/contacts/${encodeURIComponent(id)}`, { method: "DELETE" });
      navigate("/ui/contacts");
    } catch (err) {
      setAlertText(errorText(err));
    }
  }

  if (load.status === "loading") {
    return (
      <section className="panel" aria-busy="true">
        <p>Loading…</p>
      </section>
    );
  }

  if (load.status === "error") {
    return (
      <section className="panel">
        <div role="alert" className="alert" data-testid="contacts-alert">
          {load.message}
        </div>
        <NavLink href="/ui/contacts">Back to contacts</NavLink>
      </section>
    );
  }

  const c = load.value;
  return (
    <section className="panel">
      {alertText && (
        <div role="alert" className="alert" data-testid="contacts-alert">
          {alertText}
        </div>
      )}

      <dl className="detail" data-testid="contacts-detail">
        <dt>Id</dt>
        <dd>{c.id}</dd>
        <dt>Name</dt>
        <dd>{c.name}</dd>
        <dt>Email</dt>
        <dd>{c.email}</dd>
        <dt>Phone</dt>
        <dd>{c.phone ?? ""}</dd>
      </dl>

      <div className="actions">
        <button type="button" data-testid="contacts-delete" onClick={() => setConfirming(true)}>
          Delete
        </button>
        <NavLink href="/ui/contacts">Back to contacts</NavLink>
      </div>

      {confirming && (
        <dialog open className="confirm">
          <p>Delete {c.name}?</p>
          <div className="actions">
            <button type="button" data-testid="contacts-confirm-delete" onClick={remove}>
              Delete
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </dialog>
      )}
    </section>
  );
}
