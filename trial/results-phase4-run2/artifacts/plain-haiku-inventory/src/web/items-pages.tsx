import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, errorText } from "./api.ts";
import { Link, navigate } from "./router.tsx";
import { createItemSchema, updateItemSchema, type Item } from "../shared/items.ts";

const yesNo = (value: boolean) => (value ? "Yes" : "No");

function Alert({ testid, children }: { testid: string; children: ReactNode }) {
  return (
    <div role="alert" className="alert" data-testid={testid}>
      {children}
    </div>
  );
}

function Loading() {
  return (
    <div aria-busy="true" className="skeleton">
      Loading…
    </div>
  );
}

// ---------- list: /ui/items ----------

export function ItemsListPage() {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api<Item[]>("GET", "/items").then(
      (rows) => {
        if (!alive) return;
        setItems(rows);
        setLoading(false);
      },
      (err) => {
        if (!alive) return;
        setError(errorText(err));
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  return (
    <section className="page">
      <div className="page-head">
        <h1>Items</h1>
        <button type="button" data-testid="items-new" onClick={() => navigate("/ui/items/new")}>
          New
        </button>
      </div>
      {loading ? (
        <Loading />
      ) : error !== null ? (
        <Alert testid="items-alert">{error}</Alert>
      ) : items.length === 0 ? (
        <p className="empty" data-testid="items-empty">
          No items yet.
        </p>
      ) : (
        <table data-testid="items-table">
          <thead>
            <tr>
              <th>Sku</th>
              <th>Name</th>
              <th>Quantity</th>
              <th>Archived</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} data-testid={`items-row-${item.id}`}>
                <td>
                  <Link to={`/ui/items/${encodeURIComponent(item.id)}`}>{item.sku}</Link>
                </td>
                <td>{item.name}</td>
                <td>{item.quantity}</td>
                <td>{yesNo(item.archived)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

// ---------- form: /ui/items/new and /ui/items/<id>/edit ----------

function TextField(props: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const { id, label, value, onChange, error } = props;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        data-testid={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? "true" : undefined}
      />
      {error ? (
        <span id={`${id}-error`} className="field-error">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function ItemFormPage(props: { mode: "create" } | { mode: "edit"; id: string }) {
  const editId = props.mode === "edit" ? props.id : null;
  const isEdit = editId !== null;

  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (editId === null) return;
    let alive = true;
    setLoading(true);
    api<Item>("GET", `/items/${encodeURIComponent(editId)}`).then(
      (item) => {
        if (!alive) return;
        setSku(item.sku);
        setName(item.name);
        setQuantity(String(item.quantity));
        setLoading(false);
      },
      (err) => {
        if (!alive) return;
        setLoadError(errorText(err));
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [editId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    // Digits only become numbers; anything else is passed on as text so the schema refuses it.
    const q = quantity.trim();
    const parsedQuantity: number | string | undefined =
      q === "" ? undefined : /^\d+$/.test(q) ? Number(q) : q;
    const input = isEdit ? { name, quantity: parsedQuantity } : { sku, name, quantity: parsedQuantity };

    const result = isEdit ? updateItemSchema.safeParse(input) : createItemSchema.safeParse(input);
    if (!result.success) {
      const errors: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});

    setSaving(true);
    try {
      const saved = isEdit
        ? await api<Item>("PATCH", `/items/${encodeURIComponent(editId)}`, result.data)
        : await api<Item>("POST", "/items", result.data);
      navigate(`/ui/items/${encodeURIComponent(saved.id)}`);
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <section className="page">
        <Loading />
      </section>
    );
  }
  if (loadError !== null) {
    return (
      <section className="page">
        <Alert testid="items-alert">{loadError}</Alert>
      </section>
    );
  }

  return (
    <section className="page">
      <h1>{isEdit ? "Edit item" : "New item"}</h1>
      <form noValidate className="form" onSubmit={submit}>
        {formError !== null ? <Alert testid="items-form-error">{formError}</Alert> : null}

        {isEdit ? (
          <div className="field">
            <span className="label">Sku</span>
            <div id="items-field-sku" data-testid="items-field-sku">
              {sku}
            </div>
          </div>
        ) : (
          <TextField
            id="items-field-sku"
            label="Sku"
            value={sku}
            onChange={setSku}
            error={fieldErrors.sku}
          />
        )}
        <TextField
          id="items-field-name"
          label="Name"
          value={name}
          onChange={setName}
          error={fieldErrors.name}
        />
        <TextField
          id="items-field-quantity"
          label="Quantity"
          value={quantity}
          onChange={setQuantity}
          error={fieldErrors.quantity}
        />

        <div className="actions">
          <button type="submit" data-testid="items-submit" disabled={saving}>
            {isEdit ? "Save" : "Create"}
          </button>
          <Link to={isEdit ? `/ui/items/${encodeURIComponent(editId)}` : "/ui/items"}>Cancel</Link>
        </div>
      </form>
    </section>
  );
}

// ---------- detail: /ui/items/<id> ----------

export function ItemDetailPage({ id }: { id: string }) {
  const path = `/items/${encodeURIComponent(id)}`;
  const [loading, setLoading] = useState(true);
  const [item, setItem] = useState<Item | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [delta, setDelta] = useState("");
  const [adjusting, setAdjusting] = useState(false);
  const [archiving, setArchiving] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    api<Item>("GET", path).then(
      (row) => {
        if (!alive) return;
        setItem(row);
        setLoading(false);
      },
      (err) => {
        if (!alive) return;
        setItem(null);
        setError(errorText(err));
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [path]);

  async function adjust() {
    const t = delta.trim();
    const amount = /^-?\d+$/.test(t) ? Number(t) : t;
    setAdjusting(true);
    setError(null);
    try {
      setItem(await api<Item>("POST", `${path}/adjust`, { delta: amount }));
      setDelta("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setAdjusting(false);
    }
  }

  async function archive() {
    setArchiving(true);
    setError(null);
    try {
      setItem(await api<Item>("POST", `${path}/archive`));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setArchiving(false);
    }
  }

  async function remove() {
    setError(null);
    try {
      await api<void>("DELETE", path);
      navigate("/ui/items");
    } catch (err) {
      setDialogOpen(false);
      setError(errorText(err));
    }
  }

  if (loading) {
    return (
      <section className="page">
        <Loading />
      </section>
    );
  }

  return (
    <section className="page">
      <div className="page-head">
        <h1>Item</h1>
        <Link to="/ui/items">Back to items</Link>
      </div>
      {error !== null ? <Alert testid="items-alert">{error}</Alert> : null}

      {item !== null ? (
        <>
          <dl className="detail" data-testid="items-detail">
            <dt>Id</dt>
            <dd>{item.id}</dd>
            <dt>Sku</dt>
            <dd>{item.sku}</dd>
            <dt>Name</dt>
            <dd>{item.name}</dd>
            <dt>Quantity</dt>
            <dd>{item.quantity}</dd>
            <dt>Archived</dt>
            <dd>{yesNo(item.archived)}</dd>
          </dl>

          <div className="actions">
            <button
              type="button"
              data-testid="items-edit"
              onClick={() => navigate(`/ui/items/${encodeURIComponent(id)}/edit`)}
            >
              Edit
            </button>
            <button type="button" data-testid="items-delete" onClick={() => setDialogOpen(true)}>
              Delete
            </button>
          </div>

          <div className="counter">
            <label htmlFor="items-counter-adjust-input">Adjust delta</label>
            <input
              id="items-counter-adjust-input"
              data-testid="items-counter-adjust-input"
              type="text"
              value={delta}
              onChange={(e) => setDelta(e.target.value)}
            />
            <button
              type="button"
              data-testid="items-counter-adjust-button"
              disabled={adjusting}
              onClick={adjust}
            >
              Adjust
            </button>
          </div>

          <div className="actions">
            <button
              type="button"
              data-testid="items-action-archive"
              disabled={archiving}
              onClick={archive}
            >
              Archive
            </button>
          </div>
        </>
      ) : null}

      {dialogOpen ? (
        <dialog open className="dialog" aria-labelledby="items-delete-title">
          <h2 id="items-delete-title">Delete this item?</h2>
          <div className="actions">
            <button type="button" data-testid="items-confirm-delete" onClick={remove}>
              Delete
            </button>
            <button type="button" onClick={() => setDialogOpen(false)}>
              Cancel
            </button>
          </div>
        </dialog>
      ) : null}
    </section>
  );
}
