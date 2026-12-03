import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  Field,
  FilterBar,
  Form,
  PageHeader,
  Pagination,
  SelectField,
  Skeleton,
  Table,
  TextArea,
  TextField,
  type TableColumn,
} from "panel-frame-ui";
import { api, queryClient } from "./api.ts";
import { Link, navigate, useLocation } from "./router.tsx";
import {
  displayValue,
  fieldLabel,
  resources,
  words,
  type FieldDef,
  type ResourceDef,
  type ResourcePath,
  type Row,
} from "./resources.ts";
import { filterStoreFor, formStoreFor, type FormValues } from "./stores.ts";
import { fieldErrors, numberFromText } from "../shared/common.ts";

const PAGE_SIZE = 20;

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

/* ---------- reference lookups ---------- */

async function fetchAll(path: ResourcePath): Promise<Row[]> {
  if (resources[path].paginated) {
    const page = await api<{ items: Row[] }>("GET", `/${path}?limit=1000`);
    return page.items;
  }
  return api<Row[]>("GET", `/${path}`);
}

function useAll(path: ResourcePath, enabled = true) {
  return useQuery({ queryKey: [path, "all"], queryFn: () => fetchAll(path), enabled });
}

/** Rows of every resource the given fields refer to, by id, for showing display values. */
function useLookups(fields: FieldDef[]) {
  const needs = (p: ResourcePath) => fields.some((f) => f.ref === p && resources[p].displayField);
  const openings = useAll("openings", needs("openings"));
  const candidates = useAll("candidates", needs("candidates"));
  const maps: Partial<Record<ResourcePath, Map<string, Row>>> = {};
  if (openings.data) maps.openings = new Map(openings.data.map((r) => [r.id, r]));
  if (candidates.data) maps.candidates = new Map(candidates.data.map((r) => [r.id, r]));
  const pending =
    (needs("openings") && openings.isPending) || (needs("candidates") && candidates.isPending);
  return { maps, pending };
}

type Lookups = ReturnType<typeof useLookups>["maps"];

function showValue(field: FieldDef, value: unknown, lookups: Lookups): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (field.ref) {
    const target = resources[field.ref];
    if (!target.displayField) return String(value);
    const row = lookups[field.ref]?.get(String(value));
    return row ? displayValue(target, row) : String(value);
  }
  return String(value);
}

/* ---------- shared bits ---------- */

function Busy({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="app-stack">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} style={{ blockSize: "1.6rem" }} />
      ))}
    </div>
  );
}

function ErrorAlert({ path, message }: { path: string; message: string }) {
  return (
    <Alert tone="error" data-testid={`${path}-alert`} role="alert">
      {message}
    </Alert>
  );
}

/** The list table: panel-frame-ui's Table, with each body row tagged `<path>-row-<id>`. */
function DataTable({ def, rows, omit }: { def: ResourceDef; rows: Row[]; omit?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const lookups = useLookups(def.fields).maps;
  const shown = def.fields.filter((f) => f.name !== omit && f.kind !== "longtext");
  const columns: TableColumn<Row>[] = [];
  const idFirst = !def.displayField;
  if (idFirst) {
    columns.push({
      key: "id",
      header: "Id",
      cell: (row) => <Link href={`/ui/${def.path}/${row.id}`}>{row.id}</Link>,
    });
  }
  shown.forEach((f, i) => {
    columns.push({
      key: f.name,
      header: fieldLabel(f),
      align: f.kind === "int" ? "end" : "start",
      cell: (row) => {
        const text = showValue(f, row[f.name], lookups);
        return !idFirst && i === 0 ? <Link href={`/ui/${def.path}/${row.id}`}>{text}</Link> : text;
      },
    });
  });

  useLayoutEffect(() => {
    const trs = wrap.current?.querySelectorAll("tbody > tr");
    trs?.forEach((tr, i) => {
      const row = rows[i];
      if (row) tr.setAttribute("data-testid", `${def.path}-row-${row.id}`);
    });
  });

  return (
    <div ref={wrap} data-testid={`${def.path}-table`}>
      <Table caption={def.plural} hideCaption columns={columns} rows={rows} rowKey={(r) => r.id} />
    </div>
  );
}

/* ---------- list ---------- */

export function ListPage({ def }: { def: ResourceDef }) {
  const { search } = useLocation();
  const useFilters = filterStoreFor(def.path);
  const drafts = useFilters((s) => s.drafts);
  const setDraft = useFilters((s) => s.setDraft);
  const resetDrafts = useFilters((s) => s.reset);

  const applied: Record<string, string> = {};
  for (const f of def.filters) {
    const v = search.get(f);
    if (v) applied[f] = v;
  }
  const appliedKey = JSON.stringify(applied);
  useEffect(() => {
    resetDrafts(JSON.parse(appliedKey) as Record<string, string>);
  }, [appliedKey, resetDrafts]);

  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const qs = new URLSearchParams(applied);
  if (def.paginated) {
    qs.set("limit", String(PAGE_SIZE));
    qs.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const query = useQuery({
    queryKey: [def.path, "list", qs.toString()],
    queryFn: async () => {
      const data = await api<Row[] | { items: Row[]; total: number }>("GET", `/${def.path}?${qs}`);
      return Array.isArray(data) ? { items: data, total: data.length } : data;
    },
  });
  const lookups = useLookups(def.fields);
  const busy = query.isPending || lookups.pending;

  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const f of def.filters) {
      const v = (drafts[f] ?? "").trim();
      if (v) next.set(f, v);
    }
    const s = next.toString();
    navigate(`/ui/${def.path}${s ? `?${s}` : ""}`);
  }

  function goToPage(n: number) {
    const next = new URLSearchParams(search);
    next.set("page", String(n));
    navigate(`/ui/${def.path}?${next}`);
  }

  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow="hiring"
        title={<span className="app-cursor">{def.plural}</span>}
        actions={
          <Button data-testid={`${def.path}-new`} onClick={() => navigate(`/ui/${def.path}/new`)}>
            New
          </Button>
        }
      />
      {def.filters.length > 0 && (
        <FilterBar label={`Filter ${def.plural.toLowerCase()}`} onSubmit={apply} actions={<Button type="submit">Apply</Button>}>
          {def.filters.map((name) => {
            const field = def.fields.find((f) => f.name === name)!;
            const id = `${def.path}-filter-${name}`;
            if (field.kind === "bool") {
              return (
                <SelectField
                  key={name}
                  id={id}
                  data-testid={id}
                  label={fieldLabel(field)}
                  value={drafts[name] ?? ""}
                  onChange={(e) => setDraft(name, e.target.value)}
                >
                  <option value="">Any</option>
                  <option value="true">Yes</option>
                  <option value="false">No</option>
                </SelectField>
              );
            }
            return (
              <TextField
                key={name}
                id={id}
                data-testid={id}
                label={fieldLabel(field)}
                type="text"
                value={drafts[name] ?? ""}
                onChange={(e) => setDraft(name, e.target.value)}
              />
            );
          })}
        </FilterBar>
      )}
      {busy ? (
        <Busy lines={5} />
      ) : query.isError ? (
        <ErrorAlert path={def.path} message={errorMessage(query.error)} />
      ) : query.data.items.length === 0 ? (
        <div data-testid={`${def.path}-empty`}>
          <EmptyState title={`No ${def.plural.toLowerCase()} here yet`} description="Nothing matches. Add one with New." />
        </div>
      ) : (
        <Card>
          <DataTable def={def} rows={query.data.items} />
        </Card>
      )}
      {def.paginated && !busy && !query.isError && (
        <div data-testid={`${def.path}-pagination`}>
          <Pagination page={page} pageCount={pageCount} onPageChange={goToPage} />
        </div>
      )}
    </div>
  );
}

/* ---------- detail ---------- */

function ChildTable({ parent, parentId, path, via }: { parent: ResourceDef; parentId: string; path: ResourcePath; via: string }) {
  const def = resources[path];
  const query = useQuery({
    queryKey: [path, "children", parent.path, parentId],
    queryFn: () => api<Row[]>("GET", `/${parent.path}/${parentId}/${path}`),
  });
  const lookups = useLookups(def.fields.filter((f) => f.name !== via));
  return (
    <section className="app-stack">
      <h2>{def.plural}</h2>
      {query.isPending || lookups.pending ? (
        <Busy />
      ) : query.isError ? (
        <ErrorAlert path={path} message={errorMessage(query.error)} />
      ) : query.data.length === 0 ? (
        <div data-testid={`${path}-empty`}>
          <EmptyState title={`No ${def.plural.toLowerCase()} yet`} />
        </div>
      ) : (
        <Card>
          <DataTable def={def} rows={query.data} omit={via} />
        </Card>
      )}
    </section>
  );
}

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const query = useQuery({
    queryKey: [def.path, "detail", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
  });
  const lookups = useLookups(def.fields);
  const [alert, setAlert] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const action = useMutation({
    mutationFn: (name: string) => api<Row>("POST", `/${def.path}/${id}/${name}`),
    onMutate: () => setAlert(null),
    onSuccess: (row) => {
      queryClient.setQueryData([def.path, "detail", id], row);
      void queryClient.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "detail" && q.queryKey[2] === id),
      });
    },
    onError: (err) => setAlert(errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onMutate: () => setAlert(null),
    onSuccess: () => {
      setConfirmOpen(false);
      queryClient.removeQueries({ queryKey: [def.path, "detail", id] });
      void queryClient.invalidateQueries();
      navigate(`/ui/${def.path}`);
    },
    onError: (err) => {
      setConfirmOpen(false);
      setAlert(errorMessage(err));
    },
  });

  if (query.isPending || lookups.pending) return <Busy lines={6} />;
  if (query.isError) {
    return (
      <div className="app-stack">
        <PageHeader title={words(def.singular)} />
        <ErrorAlert path={def.path} message={errorMessage(query.error)} />
        <div>
          <Link href={`/ui/${def.path}`}>Back to {def.plural.toLowerCase()}</Link>
        </div>
      </div>
    );
  }
  const row = query.data;
  const items = [
    { label: "Id", value: row.id },
    ...def.fields.map((f) => ({ label: fieldLabel(f), value: showValue(f, row[f.name], lookups.maps) })),
  ];

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link href={`/ui/${def.path}`}>{def.plural}</Link>}
        title={displayValue(def, row)}
        actions={
          <div className="app-row">
            <Button variant="secondary" data-testid={`${def.path}-edit`} onClick={() => navigate(`/ui/${def.path}/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="danger" data-testid={`${def.path}-delete`} onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </div>
        }
      />
      {alert && <ErrorAlert path={def.path} message={alert} />}
      <Card>
        <DescriptionList data-testid={`${def.path}-detail`} items={items} />
      </Card>
      {def.actions.length > 0 && (
        <div className="app-row" role="group" aria-label="Moves">
          {def.actions.map((name) => (
            <Button
              key={name}
              variant="secondary"
              data-testid={`${def.path}-action-${name}`}
              disabled={action.isPending}
              onClick={() => action.mutate(name)}
            >
              {words(name)}
            </Button>
          ))}
        </div>
      )}
      {def.children.map((c) => (
        <ChildTable key={c.path} parent={def} parentId={id} path={c.path} via={c.via} />
      ))}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Delete this ${def.singular}?`}
        description="This can't be undone."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmDisabled={remove.isPending}
        onConfirm={() => remove.mutate()}
        confirmButtonProps={{ "data-testid": `${def.path}-confirm-delete` }}
      />
    </div>
  );
}

/* ---------- forms ---------- */

function initialValues(def: ResourceDef, row?: Row): FormValues {
  const values: FormValues = {};
  for (const f of def.fields.filter((x) => x.form)) {
    const v = row?.[f.name];
    if (f.kind === "bool") values[f.name] = v === true;
    else values[f.name] = v === null || v === undefined ? "" : String(v);
  }
  return values;
}

function toBody(def: ResourceDef, values: FormValues, editing: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const f of def.fields) {
    if (!f.form || (editing && f.fixed)) continue;
    const v = values[f.name];
    if (f.kind === "bool") {
      body[f.name] = v === true;
      continue;
    }
    const text = typeof v === "string" ? v : "";
    if (f.kind === "int") {
      const n = numberFromText(text);
      body[f.name] = n === undefined ? (f.required ? undefined : null) : n;
    } else if (text.trim() === "") {
      body[f.name] = f.required ? (f.choices ? undefined : "") : null;
    } else {
      body[f.name] = text;
    }
  }
  return body;
}

function RefSelect({ def, field, value, error, onChange }: { def: ResourceDef; field: FieldDef; value: string; error?: string; onChange: (v: string) => void }) {
  const target = resources[field.ref!];
  const options = useAll(field.ref!);
  const id = `${def.path}-field-${field.name}`;
  return (
    <SelectField id={id} data-testid={id} label={fieldLabel(field)} value={value} error={error} onChange={(e) => onChange(e.target.value)}>
      <option value=""></option>
      {(options.data ?? []).map((r) => (
        <option key={r.id} value={r.id}>
          {displayValue(target, r)}
        </option>
      ))}
    </SelectField>
  );
}

function FormFields({ def, values, errors, editing, row, onChange }: {
  def: ResourceDef;
  values: FormValues;
  errors: Record<string, string>;
  editing: boolean;
  row?: Row;
  onChange: (name: string, value: string | boolean) => void;
}) {
  const lookups = useLookups(def.fields).maps;
  return (
    <>
      {def.fields
        .filter((f) => f.form)
        .map((f) => {
          const id = `${def.path}-field-${f.name}`;
          const label = fieldLabel(f);
          const error = errors[f.name];
          const text = typeof values[f.name] === "string" ? (values[f.name] as string) : "";
          if (editing && f.fixed) {
            return (
              <Field key={f.name} id={id} label={label}>
                {(p) => (
                  <span id={p.id} data-testid={id} className="app-fixed">
                    {showValue(f, row?.[f.name], lookups)}
                  </span>
                )}
              </Field>
            );
          }
          if (f.kind === "bool") {
            return (
              <Checkbox
                key={f.name}
                id={id}
                data-testid={id}
                label={label}
                error={error}
                checked={values[f.name] === true}
                onChange={(e) => onChange(f.name, e.target.checked)}
              />
            );
          }
          if (f.kind === "longtext") {
            return (
              <TextArea key={f.name} id={id} data-testid={id} label={label} error={error} value={text} onChange={(e) => onChange(f.name, e.target.value)} />
            );
          }
          if (f.kind === "ref") {
            return <RefSelect key={f.name} def={def} field={f} value={text} error={error} onChange={(v) => onChange(f.name, v)} />;
          }
          const listId = f.choices ? `${id}-choices` : undefined;
          return (
            <div key={f.name}>
              <TextField
                id={id}
                data-testid={id}
                label={label}
                type={f.kind === "email" ? "email" : "text"}
                inputMode={f.kind === "int" ? "numeric" : undefined}
                placeholder={f.kind === "date" ? "YYYY-MM-DD" : f.choices ? f.choices.join(" | ") : undefined}
                hint={f.choices ? `One of: ${f.choices.join(", ")}` : undefined}
                list={listId}
                autoComplete="off"
                error={error}
                value={text}
                onChange={(e) => onChange(f.name, e.target.value)}
              />
              {f.choices && (
                <datalist id={listId}>
                  {f.choices.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              )}
            </div>
          );
        })}
    </>
  );
}

export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const editing = id !== undefined;
  const query = useQuery({
    queryKey: [def.path, "detail", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
    enabled: editing,
  });
  if (editing && query.isPending) return <Busy lines={5} />;
  if (editing && query.isError) {
    return (
      <div className="app-stack">
        <PageHeader title={`Edit ${def.singular}`} />
        <ErrorAlert path={def.path} message={errorMessage(query.error)} />
      </div>
    );
  }
  return <FormBody def={def} id={id} row={query.data} />;
}

function FormBody({ def, id, row }: { def: ResourceDef; id?: string; row?: Row }) {
  const editing = id !== undefined;
  const key = `${def.path}:${id ?? "new"}`;
  const useForm = formStoreFor(def.path);
  const draft = useForm((s) => s.drafts[key]);
  const setDraft = useForm((s) => s.setDraft);
  const clearDraft = useForm((s) => s.clear);
  const [initial] = useState(() => initialValues(def, row));
  const values = draft ?? initial;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing ? api<Row>("PATCH", `/${def.path}/${id}`, body) : api<Row>("POST", `/${def.path}`, body),
    onSuccess: (saved) => {
      clearDraft(key);
      queryClient.setQueryData([def.path, "detail", saved.id], saved);
      void queryClient.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "detail" && q.queryKey[2] === saved.id),
      });
      navigate(`/ui/${def.path}/${saved.id}`);
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const body = toBody(def, values, editing);
    const parsed = (editing ? def.editSchema : def.createSchema).safeParse(body);
    if (!parsed.success) {
      const errs = fieldErrors(parsed.error);
      const formFields = new Set(def.fields.filter((f) => f.form).map((f) => f.name));
      const own: Record<string, string> = {};
      let other: string | null = null;
      for (const [k, m] of Object.entries(errs)) {
        if (formFields.has(k)) own[k] = m;
        else other ??= m;
      }
      setErrors(own);
      if (other) setFormError(other);
      return;
    }
    setErrors({});
    save.mutate(body);
  }

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link href={`/ui/${def.path}`}>{def.plural}</Link>}
        title={editing ? `Edit ${def.singular}` : `New ${def.singular}`}
      />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={save.isPending}
          error={formError ? <span data-testid={`${def.path}-form-error`}>{formError}</span> : undefined}
          actions={
            <div className="app-row">
              <Button type="submit" data-testid={`${def.path}-submit`} disabled={save.isPending}>
                {editing ? "Save" : "Create"}
              </Button>
              <Button
                type="button"
                variant="quiet"
                onClick={() => {
                  clearDraft(key);
                  navigate(editing ? `/ui/${def.path}/${id}` : `/ui/${def.path}`);
                }}
              >
                Cancel
              </Button>
            </div>
          }
        >
          <FormFields
            def={def}
            values={values}
            errors={errors}
            editing={editing}
            row={row}
            onChange={(name, value) => setDraft(key, { ...values, [name]: value })}
          />
        </Form>
      </Card>
    </div>
  );
}
