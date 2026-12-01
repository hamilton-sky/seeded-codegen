import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Form, PageHeader, Skeleton, TextField } from "panel-frame-ui";
import {
  itemCreateSchema,
  itemUpdateSchema,
  parseNumberInput,
  type Item,
} from "../../shared/items.ts";
import { api, errorMessage } from "../api.ts";
import { fieldLabel } from "../format.ts";
import { navigate } from "../router.tsx";

type Values = { sku: string; name: string; quantity: string };
type FieldErrors = Partial<Record<keyof Values, string>>;

const emptyValues: Values = { sku: "", name: "", quantity: "" };

export function ItemForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const [values, setValues] = useState<Values>(emptyValues);
  const [loadState, setLoadState] = useState<"loading" | "ready" | { error: string }>(editing ? "loading" : "ready");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) return;
    let active = true;
    api<Item>("GET", `/items/${encodeURIComponent(id)}`)
      .then((item) => {
        if (!active) return;
        setValues({ sku: item.sku, name: item.name, quantity: String(item.quantity) });
        setLoadState("ready");
      })
      .catch((error: unknown) => active && setLoadState({ error: errorMessage(error) }));
    return () => {
      active = false;
    };
  }, [editing, id]);

  function set(field: keyof Values, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const raw = editing
      ? { name: values.name, quantity: parseNumberInput(values.quantity) }
      : { sku: values.sku, name: values.name, quantity: parseNumberInput(values.quantity) };
    const result = editing ? itemUpdateSchema.safeParse(raw) : itemCreateSchema.safeParse(raw);
    const errors: FieldErrors = {};
    if (!result.success) {
      for (const issue of result.error.issues) {
        const field = issue.path[0];
        if (field === "sku" || field === "name" || field === "quantity") {
          errors[field] ??= issue.message;
        } else {
          setFormError(issue.message);
        }
      }
    }
    if (editing && values.name.trim() === "") errors.name ??= "Name is required";
    setFieldErrors(errors);
    if (!result.success || Object.keys(errors).length > 0) return;

    setSaving(true);
    try {
      const item = editing
        ? await api<Item>("PATCH", `/items/${encodeURIComponent(id)}`, result.data)
        : await api<Item>("POST", "/items", result.data);
      navigate(`/items/${item.id}`);
    } catch (error) {
      setFormError(errorMessage(error));
      setSaving(false);
    }
  }

  const title = editing ? "Edit item" : "New item";

  if (loadState === "loading") {
    return (
      <>
        <PageHeader title={title} />
        <div aria-busy="true" className="app-loading">
          <Skeleton className="app-skeleton-row" />
          <Skeleton className="app-skeleton-row" />
        </div>
      </>
    );
  }
  if (typeof loadState === "object") {
    return (
      <>
        <PageHeader title={title} />
        <Alert tone="error" data-testid="items-alert">
          {loadState.error}
        </Alert>
      </>
    );
  }

  return (
    <>
      <PageHeader title={title} description={editing ? `SKU ${values.sku}` : "Add an item to the warehouse."} />
      <div className="app-form">
        <Form
          noValidate
          onSubmit={submit}
          busy={saving}
          error={formError ? <span data-testid="items-form-error">{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" data-testid="items-submit" disabled={saving}>
                {editing ? "Save" : "Create"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => navigate(editing ? `/items/${id}` : "/items")}
              >
                Cancel
              </Button>
            </>
          }
        >
          {editing ? (
            <div className="pf-field">
              <span className="pf-field-label">{fieldLabel("sku")}</span>
              <span id="items-field-sku" data-testid="items-field-sku" className="app-fixed-value">
                {values.sku}
              </span>
            </div>
          ) : (
            <TextField
              id="items-field-sku"
              data-testid="items-field-sku"
              label={fieldLabel("sku")}
              type="text"
              name="sku"
              value={values.sku}
              error={fieldErrors.sku}
              onChange={(event) => set("sku", event.target.value)}
            />
          )}
          <TextField
            id="items-field-name"
            data-testid="items-field-name"
            label={fieldLabel("name")}
            type="text"
            name="name"
            value={values.name}
            error={fieldErrors.name}
            onChange={(event) => set("name", event.target.value)}
          />
          <TextField
            id="items-field-quantity"
            data-testid="items-field-quantity"
            label={fieldLabel("quantity")}
            type="text"
            inputMode="numeric"
            name="quantity"
            value={values.quantity}
            error={fieldErrors.quantity}
            hint={editing ? undefined : "Starts at 0 when left empty."}
            onChange={(event) => set("quantity", event.target.value)}
          />
        </Form>
      </div>
    </>
  );
}
