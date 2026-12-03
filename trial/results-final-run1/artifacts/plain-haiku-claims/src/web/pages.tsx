import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useStore } from "zustand";
import {
  Alert,
  Box,
  Button,
  Paper,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { api, fetchAll, type Row } from "./api.ts";
import { byPath, displayField, labelOf, type FieldDef, type ResourceDef } from "./resources.ts";
import { navigate, useLocation } from "./router.ts";
import { Field, Input, linkTo, NativeDialog, Page, Select, Textarea } from "./ui.tsx";
import { createFormStore, createListStore } from "./state.ts";

const PAGE_SIZE = 10;

type ListData = Row[] | { items: Row[]; total: number };

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}

/** The rows of every resource the given fields point at, and their display names. */
function useRefData(fields: FieldDef[]) {
  const paths = [...new Set(fields.flatMap((f) => (f.kind === "ref" && f.ref ? [f.ref] : [])))];
  const results = useQueries({
    queries: paths.map((p) => ({ queryKey: ["ALL", p], queryFn: () => fetchAll(p) })),
  });
  const names = new Map<string, string>();
  const rowsBy = new Map<string, Row[]>();
  paths.forEach((p, i) => {
    const rows = results[i]?.data ?? [];
    rowsBy.set(p, rows);
    const target = byPath(p);
    const shown = target ? displayField(target) : "id";
    for (const r of rows) names.set(`${p}/${r.id}`, String(r[shown] ?? r.id));
  });
  return { names, rowsBy, pending: results.some((r) => r.isPending) };
}

function cellText(f: FieldDef, value: unknown, names: Map<string, string>): string {
  if (value === null || value === undefined) return "";
  if (f.kind === "ref" && f.ref) return names.get(`${f.ref}/${String(value)}`) ?? String(value);
  return String(value);
}

function pageOf(search: string): number {
  const n = Number(new URLSearchParams(search).get("page") ?? "1");
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

function RowsTable({
  def,
  fields,
  rows,
  names,
}: {
  def: ResourceDef;
  fields: FieldDef[];
  rows: Row[];
  names: Map<string, string>;
}) {
  return (
    <Table size="small" data-testid={`${def.path}-table`}>
      <TableHead>
        <TableRow>
          {fields.map((f) => (
            <TableCell key={f.name}>{labelOf(f)}</TableCell>
          ))}
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((r) => {
          const to = `/ui/${def.path}/${r.id}`;
          return (
            <TableRow key={r.id} data-testid={`${def.path}-row-${r.id}`}>
              {fields.map((f, i) => {
                const text = cellText(f, r[f.name], names);
                return (
                  <TableCell key={f.name}>
                    {i === 0 ? (
                      <a href={to} onClick={linkTo(to)}>
                        {text}
                      </a>
                    ) : (
                      text
                    )}
                  </TableCell>
                );
              })}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function Pager({ def, page, total }: { def: ResourceDef; page: number; total: number }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const go = (n: number) => navigate(`/ui/${def.path}?page=${n}`);
  return (
    <Stack
      data-testid={`${def.path}-pagination`}
      direction="row"
      spacing={2}
      alignItems="center"
      justifyContent="flex-end"
      sx={{ mt: 2 }}
    >
      <Typography variant="body2" color="text.secondary">
        {total} in all
      </Typography>
      <Button disabled={page <= 1} onClick={() => go(page - 1)}>
        Previous
      </Button>
      <span className="pf-pagination-status">Page {page}</span>
      <Button disabled={page >= pages} onClick={() => go(page + 1)}>
        Next
      </Button>
    </Stack>
  );
}

export function ListPage({ def }: { def: ResourceDef }) {
  const { pathname, search } = useLocation();
  const [store] = useState(createListStore);
  const draft = useStore(store, (s) => s.draft);
  const applied = useStore(store, (s) => s.applied);
  const page = pageOf(search);

  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(applied)) {
    if (value.trim() !== "") params.set(name, value.trim());
  }
  if (def.paginated) {
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const url = `/${def.path}?${params.toString()}`;
  const query = useQuery({ queryKey: ["GET", url], queryFn: () => api<ListData>("GET", url) });
  const data = query.data;
  const rows: Row[] = !data ? [] : Array.isArray(data) ? data : data.items;
  const total = data && !Array.isArray(data) ? data.total : rows.length;
  const { names } = useRefData(def.fields);

  const applyFilters = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    store.getState().apply();
    if (search !== "") navigate(pathname);
  };

  return (
    <Page
      title={def.title}
      action={
        <Button variant="contained" data-testid={`${def.path}-new`} onClick={() => navigate(`/ui/${def.path}/new`)}>
          New
        </Button>
      }
    >
      {def.filters.length > 0 && (
        <Paper component="form" onSubmit={applyFilters} sx={{ p: 2, mb: 2 }}>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "flex-end" }}>
            {def.filters.map((name) => {
              const f = def.fields.find((x) => x.name === name);
              const id = `${def.path}-filter-${name}`;
              return (
                <Field key={name} id={id} label={f ? labelOf(f) : name}>
                  <Input
                    id={id}
                    data-testid={id}
                    value={draft[name] ?? ""}
                    onChange={(e) => store.getState().setDraft(name, e.target.value)}
                  />
                </Field>
              );
            })}
            <Button type="submit" variant="outlined">
              Apply
            </Button>
          </Stack>
        </Paper>
      )}

      <Box aria-busy={query.isPending ? "true" : "false"}>
        {query.isPending && <Skeleton variant="rounded" height={120} />}
        {query.isError && (
          <Alert severity="error" data-testid={`${def.path}-alert`}>
            {errorText(query.error)}
          </Alert>
        )}
        {query.isSuccess && rows.length === 0 && (
          <Typography data-testid={`${def.path}-empty`} color="text.secondary">
            Nothing here yet.
          </Typography>
        )}
        {query.isSuccess && rows.length > 0 && (
          <Paper sx={{ p: 1, overflowX: "auto" }}>
            <RowsTable def={def} fields={def.fields} rows={rows} names={names} />
          </Paper>
        )}
      </Box>

      {def.paginated && query.isSuccess && <Pager def={def} page={page} total={total} />}
    </Page>
  );
}

function ChildSection({
  parent,
  parentId,
  child,
}: {
  parent: ResourceDef;
  parentId: string;
  child: { path: string; refField: string; title: string };
}) {
  const childDef = byPath(child.path);
  const url = `/${parent.path}/${parentId}/${child.path}`;
  const query = useQuery({ queryKey: ["GET", url], queryFn: () => api<Row[]>("GET", url) });
  if (!childDef) return null;
  const fields = childDef.fields.filter((f) => f.name !== child.refField);
  const { names } = useRefData(fields);
  const rows = query.data ?? [];
  return (
    <Paper sx={{ p: 2.5, mt: 2.5 }}>
      <Typography variant="h6" gutterBottom>
        {child.title}
      </Typography>
      <Box aria-busy={query.isPending ? "true" : "false"}>
        {query.isError && (
          <Alert severity="error" data-testid={`${child.path}-alert`}>
            {errorText(query.error)}
          </Alert>
        )}
        {query.isSuccess && rows.length === 0 && (
          <Typography data-testid={`${child.path}-empty`} color="text.secondary">
            None yet.
          </Typography>
        )}
        {query.isSuccess && rows.length > 0 && (
          <Box sx={{ overflowX: "auto" }}>
            <RowsTable def={childDef} fields={fields} rows={rows} names={names} />
          </Box>
        )}
      </Box>
    </Paper>
  );
}

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const qc = useQueryClient();
  const url = `/${def.path}/${id}`;
  const query = useQuery({ queryKey: ["GET", url], queryFn: () => api<Row>("GET", url) });
  const row = query.data;
  const { names } = useRefData(def.fields);
  const [confirming, setConfirming] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (confirming && !d.open) d.showModal();
    if (!confirming && d.open) d.close();
  }, [confirming]);

  const act = useMutation({
    mutationFn: (name: string) => api<Row>("POST", `${url}/${name}`),
    onSuccess: (updated) => {
      qc.setQueryData(["GET", url], updated);
      void qc.invalidateQueries();
    },
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", url),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ["GET", url] });
      void qc.invalidateQueries();
      navigate(`/ui/${def.path}`);
    },
    onError: () => setConfirming(false),
  });

  const failure = query.error ?? act.error ?? remove.error;

  return (
    <Page title={row ? String(row[displayField(def)] ?? id) : def.title}>
      <Box aria-busy={query.isPending ? "true" : "false"}>
        {failure ? (
          <Alert severity="error" data-testid={`${def.path}-alert`} sx={{ mb: 2 }}>
            {errorText(failure)}
          </Alert>
        ) : null}

        {row && (
          <>
            <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: "wrap", gap: 1 }}>
              {def.canEdit && (
                <Button variant="outlined" data-testid={`${def.path}-edit`} onClick={() => navigate(`${url}/edit`)}>
                  Edit
                </Button>
              )}
              {def.canDelete && (
                <Button
                  variant="outlined"
                  color="error"
                  data-testid={`${def.path}-delete`}
                  onClick={() => setConfirming(true)}
                >
                  Delete
                </Button>
              )}
              {def.actions.map((a) => (
                <Button
                  key={a.name}
                  variant="contained"
                  data-testid={`${def.path}-action-${a.name}`}
                  disabled={act.isPending}
                  onClick={() => act.mutate(a.name)}
                >
                  {a.label}
                </Button>
              ))}
            </Stack>

            <Paper sx={{ p: 2.5 }}>
              <Box
                component="dl"
                data-testid={`${def.path}-detail`}
                sx={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "10px 28px", m: 0 }}
              >
                <Box component="dt" sx={{ fontWeight: 600 }}>
                  Id
                </Box>
                <Box component="dd" sx={{ m: 0 }}>
                  {row.id}
                </Box>
                {def.fields.map((f) => (
                  <Fragment key={f.name}>
                    <Box component="dt" sx={{ fontWeight: 600 }}>
                      {labelOf(f)}
                    </Box>
                    <Box component="dd" sx={{ m: 0, wordBreak: "break-word" }}>
                      {cellText(f, row[f.name], names)}
                    </Box>
                  </Fragment>
                ))}
              </Box>
            </Paper>

            {def.children.map((c) => (
              <ChildSection key={c.path} parent={def} parentId={id} child={c} />
            ))}
          </>
        )}
      </Box>

      {def.canDelete && (
        <NativeDialog ref={dialogRef} onClose={() => setConfirming(false)}>
          <Typography variant="h6" gutterBottom>
            Delete this {def.singular}?
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            This cannot be undone.
          </Typography>
          <Stack direction="row" spacing={1} justifyContent="flex-end">
            <Button onClick={() => setConfirming(false)}>Cancel</Button>
            <Button
              variant="contained"
              color="error"
              data-testid={`${def.path}-confirm-delete`}
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Delete
            </Button>
          </Stack>
        </NativeDialog>
      )}
    </Page>
  );
}

function valuesFrom(def: ResourceDef, row: Row): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of def.fields) {
    const v = row[f.name];
    out[f.name] = v === null || v === undefined ? "" : String(v);
  }
  return out;
}

/** Turns the typed text into the request body, and checks it with the same schema the server uses. */
function buildBody(
  def: ResourceDef,
  editing: boolean,
  values: Record<string, string>,
): { body: Record<string, unknown>; errors: Record<string, string> } {
  const body: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const f of def.fields) {
    if (f.input === "none" || (editing && f.fixed)) continue;
    const raw = values[f.name] ?? "";
    if (f.kind === "number") {
      if (/^\s*-?\d+(\.\d+)?\s*$/.test(raw)) body[f.name] = Number(raw);
      else errors[f.name] = `${labelOf(f)} must be a number`;
    } else if (raw.trim() === "" && !f.required) {
      body[f.name] = null;
    } else {
      body[f.name] = raw;
    }
  }
  if (Object.keys(errors).length > 0) return { body, errors };
  const schema = editing ? def.editSchema : def.createSchema;
  const result = schema?.safeParse(body);
  if (result && !result.success) {
    for (const issue of result.error.issues) {
      const key = String(issue.path[0] ?? "");
      const f = def.fields.find((x) => x.name === key);
      if (f && !(key in errors)) errors[key] = `${labelOf(f)} ${issue.message}`;
    }
  }
  return { body, errors };
}

export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const qc = useQueryClient();
  const editing = id !== undefined;
  const itemUrl = `/${def.path}/${id ?? ""}`;
  const query = useQuery({
    queryKey: ["GET", itemUrl],
    queryFn: () => api<Row>("GET", itemUrl),
    enabled: editing,
  });
  const [store] = useState(createFormStore);
  const values = useStore(store, (s) => s.values);
  const loaded = useStore(store, (s) => s.loaded);
  const { names, rowsBy, pending } = useRefData(def.fields);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const row = query.data;

  useEffect(() => {
    if (row && !store.getState().loaded) store.getState().load(valuesFrom(def, row));
  }, [row, def, store]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing ? api<Row>("PATCH", itemUrl, body) : api<Row>("POST", `/${def.path}`, body),
    onSuccess: (saved) => {
      void qc.invalidateQueries();
      navigate(`/ui/${def.path}/${saved.id}`);
    },
    onError: (e) => setFormError(errorText(e)),
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    const result = buildBody(def, editing, values);
    setErrors(result.errors);
    if (Object.keys(result.errors).length === 0) save.mutate(result.body);
  };

  const renderField = (f: FieldDef): ReactNode => {
    const controlId = `${def.path}-field-${f.name}`;
    const label = labelOf(f);
    if (editing && f.fixed) {
      return (
        <Box key={f.name} sx={{ display: "grid", gap: 0.5 }}>
          <Typography variant="body2" color="text.secondary">
            {label}
          </Typography>
          <Typography id={controlId} data-testid={controlId}>
            {row ? cellText(f, row[f.name], names) : ""}
          </Typography>
        </Box>
      );
    }
    const error = errors[f.name];
    const value = values[f.name] ?? "";
    const onChange = (v: string) => store.getState().setValue(f.name, v);
    let control: ReactNode;
    if (f.kind === "ref") {
      const options = (f.ref ? rowsBy.get(f.ref) : undefined) ?? [];
      control = (
        <Select
          key={pending ? "loading" : "ready"}
          id={controlId}
          data-testid={controlId}
          aria-invalid={error !== undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="" />
          {options.map((r) => (
            <option key={r.id} value={r.id}>
              {names.get(`${f.ref}/${r.id}`) ?? r.id}
            </option>
          ))}
        </Select>
      );
    } else if (f.kind === "longtext") {
      control = (
        <Textarea
          id={controlId}
          data-testid={controlId}
          aria-invalid={error !== undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    } else {
      control = (
        <Input
          id={controlId}
          data-testid={controlId}
          aria-invalid={error !== undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    }
    return (
      <Field key={f.name} id={controlId} label={label} error={error}>
        {control}
      </Field>
    );
  };

  const busy = (editing && query.isPending) || pending;
  const backTo = editing ? `/ui/${def.path}/${id}` : `/ui/${def.path}`;

  return (
    <Page title={editing ? `Edit ${def.singular}` : `New ${def.singular}`}>
      <Box aria-busy={busy ? "true" : "false"}>
        {query.isError && (
          <Alert severity="error" data-testid={`${def.path}-alert`}>
            {errorText(query.error)}
          </Alert>
        )}
        {(!editing || query.isSuccess) && (
          <Paper component="form" noValidate onSubmit={onSubmit} sx={{ p: 3, maxWidth: 640 }}>
            <Stack spacing={2.5}>
              {formError && (
                <Alert severity="error" data-testid={`${def.path}-form-error`}>
                  {formError}
                </Alert>
              )}
              {def.fields.filter((f) => f.input !== "none").map(renderField)}
              <Stack direction="row" spacing={1.5}>
                <Button
                  type="submit"
                  variant="contained"
                  data-testid={`${def.path}-submit`}
                  disabled={save.isPending || (editing && !loaded)}
                >
                  {editing ? "Save" : "Create"}
                </Button>
                <Button onClick={() => navigate(backTo)}>Cancel</Button>
              </Stack>
            </Stack>
          </Paper>
        )}
      </Box>
    </Page>
  );
}
