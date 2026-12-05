import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, type UseQueryResult } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  FilterBar,
  Form,
  PageHeader,
  SelectField,
  Skeleton,
  Table,
  TextField,
  type TableColumn,
} from "panel-frame-ui";
import type { z } from "zod";
import { fieldErrors } from "../shared/common.ts";
import type { Licence } from "../shared/licences.ts";
import type { Person } from "../shared/people.ts";
import { api, queryClient } from "./api.ts";
import { Link, navigate, useRoute } from "./router.tsx";
import type { FilterStore, FormStore } from "./stores.ts";

export type Row = { id: string };

/** Shared look-ups for references: people and licences by id. */
export function usePeople() {
  return useQuery({ queryKey: ["people", "list", ""], queryFn: () => api<Person[]>("GET", "/people") });
}
export function useLicences() {
  return useQuery({ queryKey: ["licences", "list"], queryFn: () => api<Licence[]>("GET", "/licences") });
}
export function nameOf<T extends Row>(rows: T[] | undefined, id: string | null, display: (r: T) => string) {
  if (!id) return "";
  const row = rows?.find((r) => r.id === id);
  return row ? display(row) : id;
}

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function Busy() {
  return (
    <div aria-busy="true" aria-label="Loading" className="app-stack">
      <Skeleton style={{ blockSize: "2.25rem" }} />
      <Skeleton style={{ blockSize: "2.25rem" }} />
      <Skeleton style={{ blockSize: "2.25rem" }} />
    </div>
  );
}

export function ErrorAlert({ path, error }: { path: string; error: ReactNode }) {
  return (
    <Alert tone="error" role="alert" data-testid={`${path}-alert`}>
      {error}
    </Alert>
  );
}

export type Column<R> = { key: string; header: string; cell?: (row: R) => ReactNode };

/** A panel-frame-ui Table whose rows carry `<path>-row-<id>`; the first cell links to the row. */
export function DataTable<R extends Row>({
  path,
  rows,
  columns,
  caption,
}: {
  path: string;
  rows: R[];
  columns: Column<R>[];
  caption: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trs = ref.current?.querySelectorAll("tbody > tr");
    trs?.forEach((tr, i) => {
      const row = rows[i];
      if (row) tr.setAttribute("data-testid", `${path}-row-${row.id}`);
    });
  });
  const cols: TableColumn<R>[] = columns.map((c, i) => ({
    key: c.key,
    header: c.header,
    cell: (row: R) => {
      const value = c.cell ? c.cell(row) : String((row as Record<string, unknown>)[c.key] ?? "");
      return i === 0 ? <Link to={`/ui/${path}/${row.id}`}>{value || row.id}</Link> : value;
    },
  }));
  return (
    <div ref={ref}>
      <Table data-testid={`${path}-table`} caption={caption} hideCaption columns={cols} rows={rows} rowKey={(r) => r.id} />
    </div>
  );
}

/** One list page: header with New, filters, then exactly one of busy, alert, empty or table. */
export function ListView<R extends Row>({
  path,
  title,
  description,
  query,
  columns,
  filters,
  filtered,
  canCreate = true,
  footer,
}: {
  path: string;
  title: string;
  description?: string;
  query: UseQueryResult<R[]>;
  columns: Column<R>[];
  filters?: ReactNode;
  filtered?: boolean;
  canCreate?: boolean;
  footer?: ReactNode;
}) {
  let body: ReactNode;
  if (query.isPending) body = <Busy />;
  else if (query.isError) body = <ErrorAlert path={path} error={message(query.error)} />;
  else if (query.data.length === 0)
    body = (
      <div data-testid={`${path}-empty`}>
        <EmptyState
          title={filtered ? `No ${title.toLowerCase()} match these filters` : `No ${title.toLowerCase()} yet`}
          description={filtered ? "Clear the filters to see everything." : undefined}
          action={
            filtered ? (
              <Button variant="secondary" onClick={() => navigate(`/ui/${path}`)}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  else
    body = (
      <>
        <DataTable path={path} rows={query.data} columns={columns} caption={title} />
        {footer}
      </>
    );
  return (
    <div className="app-stack">
      <PageHeader
        title={title}
        description={description}
        actions={
          canCreate ? (
            <Button data-testid={`${path}-new`} onClick={() => navigate(`/ui/${path}/new`)}>
              New
            </Button>
          ) : undefined
        }
      />
      {filters}
      {body}
    </div>
  );
}

export type FilterField = { param: string; testid: string; label: string; search?: boolean };

/** The filter form: drafts live in the page's store, the URL changes on Apply. */
export function FilterForm({ path, fields, store }: { path: string; fields: FilterField[]; store: FilterStore }) {
  const { search, href } = useRoute();
  const draft = store((s) => s.draft);
  const setField = store((s) => s.set);
  const load = store((s) => s.load);
  useEffect(() => {
    const values: Record<string, string> = {};
    for (const f of fields) values[f.param] = search.get(f.param) ?? "";
    load(values);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [href]);
  const hasSearch = fields.some((f) => f.search);
  return (
    <Card>
      <FilterBar
        label={`Filter ${path}`}
        role={hasSearch ? "search" : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          const params = new URLSearchParams();
          for (const f of fields) {
            const v = (draft[f.param] ?? "").trim();
            if (v) params.set(f.param, v);
          }
          const qs = params.toString();
          navigate(`/ui/${path}${qs ? `?${qs}` : ""}`);
        }}
        actions={
          <>
            <Button type="submit">Apply</Button>
            <Button
              type="button"
              variant="secondary"
              data-testid={`${path}-clear-filters`}
              onClick={() => {
                load({});
                navigate(`/ui/${path}`);
              }}
            >
              Clear
            </Button>
          </>
        }
      >
        {fields.map((f) => (
          <TextField
            key={f.param}
            id={f.testid}
            data-testid={f.testid}
            type={f.search ? "search" : "text"}
            label={f.label}
            value={draft[f.param] ?? ""}
            onChange={(e) => setField(f.param, e.target.value)}
          />
        ))}
      </FilterBar>
    </Card>
  );
}

export type FieldSpec = {
  name: string;
  label: string;
  kind?: "text" | "email" | "select";
  options?: { value: string; label: string }[];
  placeholder?: string;
};

/** A new or edit form, checked with the shared zod schema before anything is sent. */
export function FormView({
  path,
  title,
  id,
  fields,
  schema,
  toInput,
  initial,
  loadError,
  store,
}: {
  path: string;
  title: string;
  id?: string;
  fields: FieldSpec[];
  schema: z.ZodType;
  toInput: (values: Record<string, string>) => unknown;
  initial: Record<string, string> | undefined;
  loadError?: string;
  store: FormStore;
}) {
  const key = id ?? "new";
  const state = store();
  useEffect(() => {
    if (initial && state.key !== key) state.start(key, initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, initial === undefined]);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      id ? api<Row>("PATCH", `/${path}/${id}`, body) : api<Row>("POST", `/${path}`, body),
    onSuccess: async (row) => {
      store.getState().reset();
      await queryClient.invalidateQueries();
      navigate(`/ui/${path}/${row.id}`);
    },
    onError: (e) => store.getState().setFormError(message(e)),
  });

  if (loadError) return <ErrorAlert path={path} error={loadError} />;
  if (!initial || state.key !== key) return <Busy />;

  const submit = () => {
    state.setFormError(null);
    const parsed = schema.safeParse(toInput(state.values));
    if (!parsed.success) {
      state.setErrors(fieldErrors(parsed.error));
      return;
    }
    state.setErrors({});
    save.mutate(parsed.data);
  };

  return (
    <div className="app-stack">
      <PageHeader title={title} />
      <Card>
        <Form
          noValidate
          busy={save.isPending}
          error={state.formError ? <span data-testid={`${path}-form-error`}>{state.formError}</span> : undefined}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          actions={
            <div className="app-actions">
              <Button type="submit" data-testid={`${path}-submit`} disabled={save.isPending}>
                {id ? "Save" : "Create"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => navigate(id ? `/ui/${path}/${id}` : `/ui/${path}`)}
              >
                Cancel
              </Button>
            </div>
          }
        >
          {fields.map((f) => {
            const common = {
              id: `${path}-field-${f.name}`,
              "data-testid": `${path}-field-${f.name}`,
              label: f.label,
              error: state.errors[f.name],
              value: state.values[f.name] ?? "",
            };
            if (f.kind === "select") {
              return (
                <SelectField key={f.name} {...common} onChange={(e) => state.set(f.name, e.target.value)}>
                  <option value="" />
                  {f.options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </SelectField>
              );
            }
            return (
              <TextField
                key={f.name}
                {...common}
                type={f.kind === "email" ? "email" : "text"}
                placeholder={f.placeholder}
                onChange={(e) => state.set(f.name, e.target.value)}
              />
            );
          })}
        </Form>
      </Card>
    </div>
  );
}

export type DetailItem = { label: string; value: ReactNode };

/** A row's detail: the dl, Edit and Delete, optional actions, and child tables below. */
export function DetailView<R extends Row>({
  path,
  query,
  title,
  items,
  canEdit = true,
  actions,
  children,
  alert,
}: {
  path: string;
  query: UseQueryResult<R>;
  title: (row: R) => string;
  items: (row: R) => DetailItem[];
  canEdit?: boolean;
  actions?: (row: R) => ReactNode;
  children?: (row: R) => ReactNode;
  alert?: string | null;
}) {
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api<void>("DELETE", `/${path}/${id}`),
    onSuccess: async (_data, id) => {
      setConfirm(false);
      queryClient.removeQueries({ queryKey: [path, "list"] });
      queryClient.removeQueries({ queryKey: [path, "one", id] });
      navigate(`/ui/${path}`);
      await queryClient.invalidateQueries();
    },
    onError: (e) => {
      setConfirm(false);
      setError(message(e));
    },
  });

  if (query.isPending) return <Busy />;
  if (query.isError) return <ErrorAlert path={path} error={message(query.error)} />;
  const row = query.data;
  const shown = alert ?? error;
  return (
    <div className="app-stack">
      <PageHeader
        title={title(row)}
        actions={
          <div className="app-actions">
            {canEdit && (
              <Button data-testid={`${path}-edit`} variant="secondary" onClick={() => navigate(`/ui/${path}/${row.id}/edit`)}>
                Edit
              </Button>
            )}
            <Button
              data-testid={`${path}-delete`}
              variant="danger"
              onClick={() => {
                setError(null);
                setConfirm(true);
              }}
            >
              Delete
            </Button>
          </div>
        }
      />
      {shown && <ErrorAlert path={path} error={shown} />}
      <Card>
        <DescriptionList data-testid={`${path}-detail`} items={[{ label: "Id", value: row.id }, ...items(row)]} />
      </Card>
      {actions && <div className="app-actions">{actions(row)}</div>}
      {children?.(row)}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Delete ${title(row)}?`}
        description="This can't be undone."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmDisabled={remove.isPending}
        onConfirm={() => remove.mutate(row.id)}
        confirmButtonProps={{ "data-testid": `${path}-confirm-delete` }}
      />
    </div>
  );
}

/** A table of child rows on a parent's detail page. */
export function ChildTable<R extends Row>({
  path,
  title,
  query,
  columns,
}: {
  path: string;
  title: string;
  query: UseQueryResult<R[]>;
  columns: Column<R>[];
}) {
  return (
    <section className="app-stack">
      <h2 className="app-section-title">{title}</h2>
      {query.isPending ? (
        <Busy />
      ) : query.isError ? (
        <Alert tone="error">{message(query.error)}</Alert>
      ) : query.data.length === 0 ? (
        <p>None.</p>
      ) : (
        <DataTable path={path} rows={query.data} columns={columns} caption={title} />
      )}
    </section>
  );
}
