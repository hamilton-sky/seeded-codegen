import "panel-frame-ui/styles.css";
import { useEffect, useState, type FormEvent, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import {
  createItemSchema,
  updateItemSchema,
  type ItemView,
} from "../shared/items.ts";

// ---------- helpers ----------

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/items${path}`, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? `request failed (${res.status})`);
  return data as T;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}

// A whole-number text box: "12" becomes 12; anything else stays text so the schema reports it.
function parseWhole(raw: string): number | string {
  const t = raw.trim();
  return /^-?\d+$/.test(t) ? Number(t) : raw;
}

function navigate(to: string) {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function usePathname(): string {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return path;
}

function Alert({ text }: { text: string }) {
  return (
    <div role="alert" data-testid="items-alert" className="alert">
      {text}
    </div>
  );
}

function Loading() {
  return <div aria-busy="true">Loading…</div>;
}

// ---------- list ----------

function ListPage() {
  const [rows, setRows] = useState<ItemView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ItemView[]>("GET", "")
      .then(setRows)
      .catch((err) => setError(message(err)));
  }, []);

  return (
    <main>
      <h1>Items</h1>
      <button type="button" data-testid="items-new" onClick={() => navigate("/ui/items/new")}>
        New
      </button>
      {error && <Alert text={error} />}
      {!error && rows === null && <Loading />}
      {rows && rows.length === 0 && <p data-testid="items-empty">No items yet.</p>}
      {rows && rows.length > 0 && (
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
            {rows.map((row) => (
              <tr key={row.id} data-testid={`items-row-${row.id}`}>
                <td>
                  <a href={`/ui/items/${row.id}`}>{row.sku}</a>
                </td>
                <td>{row.name}</td>
                <td>{row.quantity}</td>
                <td>{yesNo(row.archived)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}

// ---------- form (shared by create and edit) ----------

type FieldName = "sku" | "name" | "quantity";
type FieldErrors = Partial<Record<FieldName, string>>;

function collectErrors(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of issues) {
    const key = issue.path[0];
    if (key === "sku" || key === "name" || key === "quantity") out[key] = issue.message;
  }
  return out;
}

interface ItemFormProps {
  mode: "create" | "edit";
  sku: string;
  initialName: string;
  initialQuantity: string;
  send: (body: Record<string, unknown>) => Promise<void>;
}

function ItemForm(props: ItemFormProps) {
  const [sku, setSku] = useState(props.sku);
  const [name, setName] = useState(props.initialName);
  const [quantity, setQuantity] = useState(props.initialQuantity);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const whole = parseWhole(quantity);

    if (props.mode === "create") {
      const parsed = createItemSchema.safeParse({ sku, name, quantity: whole });
      if (!parsed.success) {
        setErrors(collectErrors(parsed.error.issues));
        return;
      }
      setErrors({});
      await run(() => props.send(parsed.data));
    } else {
      const parsed = updateItemSchema.safeParse({ name, quantity: whole });
      if (!parsed.success) {
        setErrors(collectErrors(parsed.error.issues));
        return;
      }
      setErrors({});
      await run(() => props.send(parsed.data));
    }
  }

  async function run(action: () => Promise<void>) {
    setSaving(true);
    try {
      await action();
    } catch (err) {
      setFormError(message(err));
    } finally {
      setSaving(false);
    }
  }

  const prefix = "items-field-";

  return (
    <form data-testid="items-form" onSubmit={onSubmit} noValidate>
      {props.mode === "create" ? (
        <Field
          name="sku"
          label="Sku"
          value={sku}
          error={errors.sku}
          onChange={setSku}
        />
      ) : (
        <div>
          <span>Sku</span>
          <p id={`${prefix}sku`} data-testid={`${prefix}sku`}>
            {props.sku}
          </p>
        </div>
      )}
      <Field name="name" label="Name" value={name} error={errors.name} onChange={setName} />
      <Field
        name="quantity"
        label="Quantity"
        value={quantity}
        error={errors.quantity}
        onChange={setQuantity}
      />
      {formError && (
        <div role="alert" data-testid="items-form-error" className="alert">
          {formError}
        </div>
      )}
      <button type="submit" data-testid="items-submit" disabled={saving}>
        {props.mode === "create" ? "Create" : "Save"}
      </button>
    </form>
  );
}

function Field(props: {
  name: FieldName;
  label: string;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const id = `items-field-${props.name}`;
  return (
    <div>
      <label htmlFor={id}>{props.label}</label>
      <input
        id={id}
        data-testid={id}
        type="text"
        value={props.value}
        aria-invalid={props.error ? "true" : undefined}
        onChange={(event) => props.onChange(event.target.value)}
      />
      {props.error && (
        <div id={`${id}-error`} className="field-error">
          {props.error}
        </div>
      )}
    </div>
  );
}

// ---------- new / edit ----------

function NewPage() {
  return (
    <main>
      <h1>New item</h1>
      <ItemForm
        mode="create"
        sku=""
        initialName=""
        initialQuantity="0"
        send={async (body) => {
          const item = await api<ItemView>("POST", "", body);
          navigate(`/ui/items/${item.id}`);
        }}
      />
    </main>
  );
}

function EditPage({ id }: { id: string }) {
  const [item, setItem] = useState<ItemView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ItemView>("GET", `/${id}`)
      .then(setItem)
      .catch((err) => setError(message(err)));
  }, [id]);

  if (error) return <main><Alert text={error} /></main>;
  if (!item) return <main><Loading /></main>;

  return (
    <main>
      <h1>Edit item</h1>
      <ItemForm
        mode="edit"
        sku={item.sku}
        initialName={item.name}
        initialQuantity={String(item.quantity)}
        send={async (body) => {
          await api<ItemView>("PATCH", `/${id}`, body);
          navigate(`/ui/items/${id}`);
        }}
      />
    </main>
  );
}

// ---------- detail ----------

function DetailPage({ id }: { id: string }) {
  const [item, setItem] = useState<ItemView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [archiving, setArchiving] = useState(false);

  useEffect(() => {
    setItem(null);
    setError(null);
    api<ItemView>("GET", `/${id}`)
      .then(setItem)
      .catch((err) => setError(message(err)));
  }, [id]);

  async function adjust() {
    setError(null);
    try {
      const raw = amount.trim();
      const body = { amount: /^-?\d+$/.test(raw) ? Number(raw) : amount };
      setItem(await api<ItemView>("POST", `/${id}/adjust`, body));
    } catch (err) {
      setError(message(err));
    }
  }

  async function archive() {
    setError(null);
    setArchiving(true);
    try {
      setItem(await api<ItemView>("POST", `/${id}/archive`));
    } catch (err) {
      setError(message(err));
    } finally {
      setArchiving(false);
    }
  }

  async function remove() {
    setError(null);
    try {
      await api<ItemView>("DELETE", `/${id}`);
      navigate("/ui/items");
    } catch (err) {
      setConfirming(false);
      setError(message(err));
    }
  }

  return (
    <main>
      <p>
        <a href="/ui/items">Back to items</a>
      </p>
      {error && <Alert text={error} />}
      {!item && !error && <Loading />}
      {item && (
        <>
          <dl data-testid="items-detail">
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

          <div>
            <button type="button" data-testid="items-edit" onClick={() => navigate(`/ui/items/${id}/edit`)}>
              Edit
            </button>
            <button type="button" data-testid="items-delete" onClick={() => setConfirming(true)}>
              Delete
            </button>
          </div>

          <div>
            <label htmlFor="items-counter-adjust-input">Adjust amount</label>
            <input
              id="items-counter-adjust-input"
              data-testid="items-counter-adjust-input"
              type="text"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
            <button type="button" data-testid="items-counter-adjust-button" onClick={adjust}>
              Adjust
            </button>
          </div>

          <div>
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
      )}

      {confirming && (
        <dialog open aria-label="Confirm delete">
          <p>Delete this item?</p>
          <button type="button" data-testid="items-confirm-delete" onClick={remove}>
            Delete
          </button>
          <button type="button" onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </dialog>
      )}
    </main>
  );
}

// ---------- routing ----------

function App(): ReactElement {
  const pathname = usePathname().replace(/\/+$/, "");
  const parts = pathname.replace(/^\/ui/, "").split("/").filter(Boolean);

  if (parts.length === 0 || (parts.length === 1 && parts[0] === "items")) return <ListPage />;
  if (parts[0] !== "items") return <Alert text="not found" />;
  if (parts[1] === "new" && parts.length === 2) return <NewPage />;
  if (parts.length === 2 && parts[1]) return <DetailPage key={parts[1]} id={parts[1]} />;
  if (parts.length === 3 && parts[2] === "edit" && parts[1]) return <EditPage key={parts[1]} id={parts[1]} />;
  return <Alert text="not found" />;
}

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(<App />);
