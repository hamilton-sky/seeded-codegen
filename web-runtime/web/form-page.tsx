// /ui/<p>/new and /ui/<p>/<id>/edit: a Form with one labelled control per field. Submitting checks the values
// with the server's own zod schema first and sends nothing when they fail; a 400 or 409 shows as the form error.
// An edit shows at once wherever the row is cached and goes back if refused (queries.tsx). A new-row form left
// half done is kept in the resource's UI store and is there again on return; Create and Cancel clear it. Breadcrumbs lead
// back to the list; with `sheet` the edit form shows in a side sheet over the list (`?open=<id>&mode=edit`).
// Copied as is into every --ui app (src/web/runtime/form-page.tsx).
import { useState, type FormEvent } from "react";
import { Breadcrumbs, Button, Checkbox, DescriptionList, Form, MultiSelect, PageHeader, SelectField, Sheet, TextArea, TextField } from "../ui/index.tsx";
import { ApiError, errorText } from "./api.ts";
import { displayOf, homeUrl, type FieldConfig, type ResourceConfig, type Row } from "./config.ts";
import { FileControl } from "./files.tsx";
import { fieldErrors, formBody, initialValues, readOnlyText, type FormValues } from "./form.ts";
import { Link, navigate, useLocation } from "./navigation.tsx";
import { useCreate, useEdit, useRefOptions, useRow, type RefOptions } from "./queries.tsx";
import { routeUrl, withParams } from "./router.ts";
import { ErrorAlert, Loading } from "./states.tsx";
import { toast, toastCopy } from "./toast-store.ts";

/**
 * One field's control: id and data-testid `<p>-field-<f>`, so the UI kit puts its error at `#<p>-field-<f>-error`.
 * A field that cannot be changed (immutable, on edit) is shown as labelled text with that id and testid instead.
 */
function Control({
  path,
  field,
  value,
  error,
  readOnly,
  options,
  parentListed,
  onChange,
}: {
  path: string;
  field: FieldConfig;
  value: string | boolean | string[];
  error: string | undefined;
  readOnly: boolean;
  options: RefOptions | null;
  /** For a ref: whether its parent has a list to choose from (else the id is typed). */
  parentListed: boolean;
  onChange: (value: string | boolean | string[]) => void;
}) {
  const id = `${path}-field-${field.name}`;
  if (readOnly) {
    const text = readOnlyText(field, value, options?.[field.name]);
    return (
      <DescriptionList
        items={[
          {
            label: field.label,
            value: (
              <span data-testid={id} id={id}>
                {text}
              </span>
            ),
          },
        ]}
      />
    );
  }
  const common = { "data-testid": id, error, id, label: field.label };
  // A select sits inside its <label>, so its name would also hold the chosen option: aria-label keeps it the label.
  if (field.kind === "boolean") return <Checkbox {...common} checked={value === true} onChange={(e) => onChange(e.target.checked)} />;
  if (field.kind === "links") {
    const chosen = Array.isArray(value) ? value : [];
    return (
      <MultiSelect {...common} aria-label={field.label} onChange={onChange} value={chosen}>
        {(options?.[field.name] ?? []).map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </MultiSelect>
    );
  }
  const text = typeof value === "string" ? value : "";
  if (field.kind === "file" || field.kind === "image") return <FileControl error={error} field={field} id={id} onChange={onChange} value={text} />;
  if (field.kind === "textarea") return <TextArea {...common} onChange={(e) => onChange(e.target.value)} value={text} />;
  if (field.kind === "ref" && parentListed) {
    return (
      <SelectField {...common} aria-label={field.label} onChange={(e) => onChange(e.target.value)} value={text}>
        <option value="">Choose…</option>
        {(options?.[field.name] ?? []).map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </SelectField>
    );
  }
  if (field.kind === "select") {
    return (
      <SelectField {...common} aria-label={field.label} onChange={(e) => onChange(e.target.value)} value={text}>
        <option value="">Choose…</option>
        {(field.options ?? []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </SelectField>
    );
  }
  // Numbers are typed as text: a number input would hide what was typed (`12abc`) instead of letting zod name it.
  const inputMode = field.kind === "integer" ? "numeric" : field.kind === "number" || field.kind === "percent" || field.kind === "money" ? "decimal" : undefined;
  const type = field.kind === "email" ? "email" : field.kind === "date" ? "date" : field.kind === "datetime" ? "datetime-local" : field.kind === "url" ? "url" : field.kind === "tel" ? "tel" : "text";
  return (
    <TextField
      {...common}
      inputMode={inputMode}
      onChange={(e) => onChange(e.target.value)}
      type={type}
      value={text}
    />
  );
}

export function FormPage({ resource, resources, id, sheet = false }: { resource: ResourceConfig; resources: ResourceConfig[]; id?: string; sheet?: boolean }) {
  const title = id === undefined ? `New ${resource.singular.toLowerCase()}` : `Edit ${resource.singular.toLowerCase()}`;
  if (id === undefined) return <FormView mode="create" resource={resource} resources={resources} start={resource.store.getState().formDraft ?? initialValues(resource.fields)} title={title} />;
  return <EditForm id={id} resource={resource} resources={resources} sheet={sheet} title={title} />;
}

/** The edit page: waits for the row, then shows the form filled with it. */
function EditForm({ resource, resources, id, sheet, title }: { resource: ResourceConfig; resources: ResourceConfig[]; id: string; sheet: boolean; title: string }) {
  const load = useRow(resource, id);
  const { pathname, search } = useLocation();
  if (load.status !== "ok") {
    const waiting = load.status === "loading" ? <Loading path={resource.path} /> : <ErrorAlert message={errorText(load.error)} path={resource.path} />;
    if (sheet)
      return (
        <Sheet onOpenChange={() => navigate(withParams(pathname, search, { open: null, mode: null, tab: null }))} open title={title}>
          {waiting}
        </Sheet>
      );
    return (
      <>
        <PageHeader title={title} />
        {waiting}
      </>
    );
  }
  return <FormView id={id} mode="edit" resource={resource} resources={resources} row={load.data} sheet={sheet} start={initialValues(resource.fields, load.data)} title={title} />;
}

function FormView({
  resource,
  resources,
  id,
  mode,
  row: editing,
  sheet = false,
  start,
  title,
}: {
  resource: ResourceConfig;
  resources: ResourceConfig[];
  id?: string;
  mode: "create" | "edit";
  /** The row being edited (edit mode). */
  row?: Row;
  sheet?: boolean;
  start: FormValues;
  title: string;
}) {
  const p = resource.path;
  const { pathname, search } = useLocation();
  const [values, setValues] = useState<FormValues>(start);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const create = useCreate(resource);
  const edit = useEdit(resource, id ?? "");
  // Set in the submit handler itself, so the button is disabled before the click returns (see detail-page.tsx).
  const [busy, setBusy] = useState(false);
  const options = useRefOptions(resource, resources);
  const store = resource.store.getState();
  // Back from an edit is the row: its page, or its sheet (the edit form leaves `mode` and keeps `open`).
  const back = id === undefined ? homeUrl(resource) : sheet ? withParams(pathname, search, { mode: null }) : routeUrl({ page: "detail", path: p, id });

  const change = (name: string, value: string | boolean | string[]) => {
    const next = { ...values, [name]: value };
    setValues(next);
    if (mode === "create") store.saveFormDraft(next);
  };
  const cancel = () => {
    if (mode === "create") store.clearFormDraft();
    navigate(back);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = formBody(resource.fields, values, mode);
    const schema = mode === "create" ? resource.createSchema : resource.editSchema;
    const problems = schema ? fieldErrors(schema, body) : {};
    setErrors(problems);
    setFormError(problems[""] ?? null);
    if (Object.keys(problems).length) return;
    setBusy(true);
    try {
      const row = mode === "create" ? await create.mutateAsync(body) : await edit.mutateAsync(body);
      if (mode === "create") store.clearFormDraft();
      toast(mode === "create" ? toastCopy.created(resource, row) : toastCopy.saved(resource, row));
      navigate(sheet ? back : resource.get ? routeUrl({ page: "detail", path: p, id: row.id }) : homeUrl(resource));
    } catch (e) {
      setFormError(errorText(e));
      // A refusal that names a field also shows beside it, so the person sees where to look.
      if (e instanceof ApiError && e.field !== undefined && resource.fields.some((f) => f.name === e.field)) setErrors({ [e.field]: e.message });
      setBusy(false);
    }
  };

  const crumbs = [
    ...(resource.list ? [{ label: resource.title, href: homeUrl(resource) }] : [{ label: resource.title }]),
    ...(mode === "edit" && id !== undefined && editing !== undefined ? [{ label: displayOf(resource, editing), ...(resource.get ? { href: routeUrl({ page: "detail" as const, path: p, id }) } : {}) }] : []),
    { label: mode === "create" ? title : "Edit" },
  ];
  const form = (
      <Form
        actions={
          <>
            <Button data-testid={`${p}-submit`} disabled={busy} type="submit">
              {mode === "create" ? "Create" : "Save"}
            </Button>
            <Button onClick={cancel} variant="secondary">
              Cancel
            </Button>
          </>
        }
        busy={busy}
        error={formError === null ? undefined : <span data-testid={`${p}-form-error`}>{formError}</span>}
        noValidate
        onSubmit={submit}
      >
        {resource.fields.filter((f) => f.server !== "readOnly" && !(mode === "create" && f.server === "editOnly")).map((f) => (
          <Control
            error={errors[f.name]}
            field={f}
            key={f.name}
            onChange={(v) => change(f.name, v)}
            options={options}
            parentListed={resources.some((r) => r.path === f.ref && r.list)}
            path={p}
            readOnly={mode === "edit" && f.immutable === true}
            value={values[f.name] ?? ""}
          />
        ))}
      </Form>
  );
  if (sheet)
    return (
      <Sheet data-testid={`${p}-sheet`} onOpenChange={() => cancel()} open title={editing ? displayOf(resource, editing) : title}>
        {form}
      </Sheet>
    );
  return (
    <>
      <Breadcrumbs items={crumbs} LinkComponent={Link} />
      <PageHeader title={title} />
      {form}
    </>
  );
}
