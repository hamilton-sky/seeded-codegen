// /ui/<p>/new and /ui/<p>/<id>/edit: a Form with one labelled control per field. Submitting checks the values
// with the server's own zod schema first and sends nothing when they fail; a 400 or 409 shows as the form error.
// Copied as is into every --ui app (src/web/runtime/form-page.tsx).
import { useEffect, useState, type FormEvent } from "react";
import { Button, Checkbox, DescriptionList, Form, PageHeader, SelectField, TextArea, TextField } from "../ui/index.tsx";
import { errorText } from "./api.ts";
import { homeUrl, type FieldConfig, type ResourceConfig } from "./config.ts";
import { useRefOptions, type RefOptions } from "./data-table.tsx";
import { fieldErrors, formBody, initialValues, readOnlyText, type FormValues } from "./form.ts";
import { navigate } from "./navigation.tsx";
import { routeUrl } from "./router.ts";
import { ErrorAlert, Loading } from "./states.tsx";

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; values: FormValues };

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
  value: string | boolean;
  error: string | undefined;
  readOnly: boolean;
  options: RefOptions | null;
  /** For a ref: whether its parent has a list to choose from (else the id is typed). */
  parentListed: boolean;
  onChange: (value: string | boolean) => void;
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
  const text = typeof value === "string" ? value : "";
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
  const inputMode = field.kind === "integer" ? "numeric" : field.kind === "number" ? "decimal" : undefined;
  return (
    <TextField
      {...common}
      inputMode={inputMode}
      onChange={(e) => onChange(e.target.value)}
      type={field.kind === "email" ? "email" : field.kind === "date" ? "date" : "text"}
      value={text}
    />
  );
}

export function FormPage({ resource, resources, id }: { resource: ResourceConfig; resources: ResourceConfig[]; id?: string }) {
  const p = resource.path;
  const mode = id === undefined ? "create" : "edit";
  const [load, setLoad] = useState<Load>(id === undefined ? { status: "ok", values: initialValues(resource.fields) } : { status: "loading" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const options = useRefOptions(resource, resources);

  useEffect(() => {
    if (id === undefined) return undefined;
    let live = true;
    resource.api.get(id).then(
      (row) => {
        if (live) setLoad({ status: "ok", values: initialValues(resource.fields, row) });
      },
      (e: unknown) => {
        if (live) setLoad({ status: "error", message: errorText(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [resource, id]);

  const title = mode === "create" ? `New ${resource.singular.toLowerCase()}` : `Edit ${resource.singular.toLowerCase()}`;
  if (load.status !== "ok")
    return (
      <>
        <PageHeader title={title} />
        {load.status === "loading" ? <Loading path={p} /> : <ErrorAlert message={load.message} path={p} />}
      </>
    );
  const { values } = load;
  const back = id === undefined ? homeUrl(resource) : routeUrl({ page: "detail", path: p, id });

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
      const row = id === undefined ? await resource.api.create(body) : await resource.api.edit(id, body);
      navigate(resource.get ? routeUrl({ page: "detail", path: p, id: row.id }) : homeUrl(resource));
    } catch (e) {
      setFormError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title={title} />
      <Form
        actions={
          <>
            <Button data-testid={`${p}-submit`} disabled={busy} type="submit">
              {mode === "create" ? "Create" : "Save"}
            </Button>
            <Button onClick={() => navigate(back)} variant="secondary">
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
            onChange={(v) => setLoad((l) => (l.status === "ok" ? { status: "ok", values: { ...l.values, [f.name]: v } } : l))}
            options={options}
            parentListed={resources.some((r) => r.path === f.ref && r.list)}
            path={p}
            readOnly={mode === "edit" && f.immutable === true}
            value={values[f.name] ?? ""}
          />
        ))}
      </Form>
    </>
  );
}
