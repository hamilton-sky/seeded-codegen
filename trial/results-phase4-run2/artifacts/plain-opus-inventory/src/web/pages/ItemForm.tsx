import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card, Form, PageHeader, Skeleton, TextField } from "panel-frame-ui";
import type { z } from "zod";
import { itemCreateSchema, itemUpdateSchema, type Item } from "../../shared/items.ts";
import { api, errorMessage } from "../api.ts";
import { useRouter } from "../router.tsx";

type Values = { sku: string; name: string; quantity: string };
type FieldErrors = Partial<Record<keyof Values, string>>;

/** A typed number as the schema should see it: whole numbers become numbers, anything else stays text. */
function toNumber(text: string): unknown {
  const t = text.trim();
  if (t === "") return undefined;
  if (/^[+-]?\d+$/.test(t)) return Number(t);
  return t;
}

function fieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && (key === "sku" || key === "name" || key === "quantity") && !out[key]) {
      out[key] = issue.message;
    }
  }
  return out;
}

export function ItemForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const { navigate } = useRouter();
  const [values, setValues] = useState<Values>({ sku: "", name: "", quantity: "" });
  const [loading, setLoading] = useState(editing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) return;
    let live = true;
    api<Item>("GET", `/items/${encodeURIComponent(id)}`)
      .then((item) => {
        if (!live) return;
        setValues({ sku: item.sku, name: item.name, quantity: String(item.quantity) });
        setLoading(false);
      })
      .catch((err) => {
        if (!live) return;
        setLoadError(errorMessage(err));
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [editing, id]);

  const set = (key: keyof Values) => (event: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: event.target.value }));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const input = editing
      ? { name: values.name, quantity: toNumber(values.quantity) }
      : { sku: values.sku, name: values.name, quantity: toNumber(values.quantity) };
    const checked = editing ? itemUpdateSchema.safeParse(input) : itemCreateSchema.safeParse(input);
    if (!checked.success) {
      setErrors(fieldErrors(checked.error));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const item = editing
        ? await api<Item>("PATCH", `/items/${encodeURIComponent(id)}`, checked.data)
        : await api<Item>("POST", "/items", checked.data);
      navigate(`/items/${item.id}`);
    } catch (err) {
      setFormError(errorMessage(err));
      setSaving(false);
    }
  }

  const title = editing ? "Edit item" : "New item";

  if (loading) {
    return (
      <div className="app-stack">
        <PageHeader title={title} />
        <div aria-busy="true" aria-label="Loading item">
          <Skeleton className="app-skeleton-line" />
          <Skeleton className="app-skeleton-line" />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="app-stack">
        <PageHeader title={title} />
        <Alert tone="error" data-testid="items-alert">
          {loadError}
        </Alert>
      </div>
    );
  }

  return (
    <div className="app-stack">
      <PageHeader title={title} />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={saving}
          actions={
            <>
              <Button type="submit" data-testid="items-submit" disabled={saving}>
                {editing ? "Save" : "Create"}
              </Button>
              <Button
                variant="secondary"
                onClick={() => navigate(editing ? `/items/${id}` : "/items")}
              >
                Cancel
              </Button>
            </>
          }
        >
          {formError ? (
            <Alert tone="error" data-testid="items-form-error">
              {formError}
            </Alert>
          ) : null}
          {editing ? (
            <div className="pf-field">
              <span className="pf-field-label">Sku</span>
              <span id="items-field-sku" data-testid="items-field-sku">
                {values.sku}
              </span>
            </div>
          ) : (
            <TextField
              id="items-field-sku"
              data-testid="items-field-sku"
              label="Sku"
              type="text"
              name="sku"
              value={values.sku}
              onChange={set("sku")}
              error={errors.sku}
            />
          )}
          <TextField
            id="items-field-name"
            data-testid="items-field-name"
            label="Name"
            type="text"
            name="name"
            value={values.name}
            onChange={set("name")}
            error={errors.name}
          />
          <TextField
            id="items-field-quantity"
            data-testid="items-field-quantity"
            label="Quantity"
            type="text"
            inputMode="numeric"
            name="quantity"
            value={values.quantity}
            onChange={set("quantity")}
            error={errors.quantity}
          />
        </Form>
      </Card>
    </div>
  );
}
