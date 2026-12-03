import { Fragment, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Box, Button, Paper, Stack, Typography } from "@mui/material";
import { fieldErrors } from "../shared/common.ts";
import { api, errorMessage } from "./api.ts";
import {
  Busy,
  DataTable,
  FieldControl,
  Label,
  NativeDialog,
  NativeInput,
  Pagination,
  ValueView,
  useLookups,
} from "./components.tsx";
import type { Option } from "./components.tsx";
import { navigate, useLocation } from "./router.tsx";
import { RESOURCES, fetchList, fieldLabel, formFields, formatValue, humanize, refKeysOf } from "./resources.ts";
import type { ChildDef, Lookups, ResourceDef, Row } from "./resources.ts";
import { NO_VALUES, useListFilterStore, useNewFormStore } from "./stores.ts";

const PAGE_SIZE = 10;

function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 3, flexWrap: "wrap" }}>
      <Typography variant="h4" component="h1">
        {title}
      </Typography>
      <Stack direction="row" spacing={1}>
        {children}
      </Stack>
    </Box>
  );
}

/* ================= list ================= */

export function ListPage({ def }: { def: ResourceDef }) {
  const { search } = useLocation();
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const drafts = useListFilterStore((s) => s.drafts[def.key]) ?? NO_VALUES;
  const applied = useListFilterStore((s) => s.applied[def.key]) ?? NO_VALUES;
  const setDraft = useListFilterStore((s) => s.setDraft);
  const apply = useListFilterStore((s) => s.apply);

  const params = new URLSearchParams();
  for (const f of def.filters) {
    const v = applied[f]?.trim();
    if (v) params.set(f, v);
  }
  if (def.paginated) {
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const list = useQuery({
    queryKey: [def.path, "list", params.toString()],
    queryFn: () => fetchList(def, params),
  });
  const refs = useLookups(refKeysOf(def));

  const onApply = (e: FormEvent) => {
    e.preventDefault();
    apply(def.key);
    if (page !== 1) navigate(`/${def.path}`);
  };

  let content: ReactNode;
  if (list.isPending || refs.pending) content = <Busy />;
  else if (list.isError)
    content = (
      <Alert severity="error" data-testid={`${def.path}-alert`}>
        {errorMessage(list.error)}
      </Alert>
    );
  else if (list.data.items.length === 0)
    content = (
      <Paper data-testid={`${def.path}-empty`} sx={{ p: 5, textAlign: "center" }}>
        <Typography color="text.secondary">No {def.plural.toLowerCase()} here yet.</Typography>
      </Paper>
    );
  else content = <DataTable def={def} rows={list.data.items} lookups={refs.lookups} />;

  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const showPager = def.paginated && list.isSuccess && (list.data.items.length > 0 || page > 1);

  return (
    <>
      <PageHeader title={def.plural}>
        <Button variant="contained" data-testid={`${def.path}-new`} onClick={() => navigate(`/${def.path}/new`)}>
          New
        </Button>
      </PageHeader>
      {def.filters.length > 0 && (
        <Paper component="form" onSubmit={onApply} sx={{ p: 2, mb: 2, display: "flex", gap: 2, alignItems: "flex-end", flexWrap: "wrap" }}>
          {def.filters.map((name) => {
            const field = def.fields.find((f) => f.name === name);
            const id = `${def.path}-filter-${name}`;
            return (
              <Box key={name} sx={{ display: "flex", flexDirection: "column", gap: 0.5, minWidth: 180, flex: "1 1 180px" }}>
                <Label htmlFor={id}>{field ? fieldLabel(field) : humanize(name)}</Label>
                <NativeInput
                  id={id}
                  data-testid={id}
                  type="text"
                  autoComplete="off"
                  value={drafts[name] ?? ""}
                  onChange={(e) => setDraft(def.key, name, e.target.value)}
                />
              </Box>
            );
          })}
          <Button type="submit" variant="outlined">
            Apply
          </Button>
        </Paper>
      )}
      {content}
      {showPager && (
        <Pagination
          path={def.path}
          page={page}
          pages={pages}
          total={total}
          onPage={(p) => navigate(p <= 1 ? `/${def.path}` : `/${def.path}?page=${p}`)}
        />
      )}
    </>
  );
}

/* ================= detail ================= */

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const qc = useQueryClient();
  const row = useQuery({
    queryKey: [def.path, "one", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
  });
  const refs = useLookups(refKeysOf(def));
  const [alert, setAlert] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const action = useMutation({
    mutationFn: (move: string) => api<Row>("POST", `/${def.path}/${id}/${move}`),
    onSuccess: async (updated) => {
      setAlert(null);
      qc.setQueryData([def.path, "one", id], updated);
      await qc.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "one" && q.queryKey[2] === id),
      });
    },
    onError: (err) => setAlert(errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onSuccess: () => {
      setConfirming(false);
      navigate(`/${def.path}`);
      qc.removeQueries({ queryKey: [def.path, "one", id] });
      void qc.invalidateQueries();
    },
    onError: (err) => {
      setConfirming(false);
      setAlert(errorMessage(err));
    },
  });

  const title = humanize(def.singular);
  if (row.isPending || refs.pending) {
    return (
      <>
        <PageHeader title={title} />
        <Busy rows={6} />
      </>
    );
  }
  if (row.isError) {
    return (
      <>
        <PageHeader title={title} />
        <Alert severity="error" data-testid={`${def.path}-alert`}>
          {errorMessage(row.error)}
        </Alert>
      </>
    );
  }
  const data = row.data;

  return (
    <>
      <PageHeader title={title}>
        {def.canEdit && (
          <Button variant="outlined" data-testid={`${def.path}-edit`} onClick={() => navigate(`/${def.path}/${id}/edit`)}>
            Edit
          </Button>
        )}
        {def.canDelete && (
          <Button variant="outlined" color="error" data-testid={`${def.path}-delete`} onClick={() => setConfirming(true)}>
            Delete
          </Button>
        )}
      </PageHeader>

      {alert && (
        <Alert severity="error" data-testid={`${def.path}-alert`} sx={{ mb: 2 }} onClose={() => setAlert(null)}>
          {alert}
        </Alert>
      )}

      <Paper sx={{ p: 3, mb: 3 }}>
        <Box
          component="dl"
          data-testid={`${def.path}-detail`}
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "max-content 1fr" },
            columnGap: 4,
            rowGap: 1.25,
            m: 0,
            "& dt": { fontWeight: 600, color: "text.secondary", fontSize: "0.9rem" },
            "& dd": { m: 0, mb: { xs: 1, sm: 0 }, wordBreak: "break-word" },
          }}
        >
          <dt>Id</dt>
          <dd>{data.id}</dd>
          {def.fields.map((f) => (
            <Fragment key={f.name}>
              <dt>{fieldLabel(f)}</dt>
              <dd>
                <ValueView field={f} value={data[f.name]} lookups={refs.lookups} />
              </dd>
            </Fragment>
          ))}
        </Box>
      </Paper>

      {def.actions.length > 0 && (
        <Paper sx={{ p: 2, mb: 3 }}>
          <Typography variant="overline" color="text.secondary">
            Move this {def.singular}
          </Typography>
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mt: 1 }}>
            {def.actions.map((a) => (
              <Button
                key={a}
                variant={a === "approve" || a === "pay" ? "contained" : "outlined"}
                color={a === "deny" || a === "lapse" ? "error" : "primary"}
                data-testid={`${def.path}-action-${a}`}
                disabled={action.isPending}
                onClick={() => action.mutate(a)}
              >
                {humanize(a)}
              </Button>
            ))}
          </Box>
        </Paper>
      )}

      {def.children.map((child) => (
        <ChildSection key={child.resource} parent={def} parentId={id} child={child} />
      ))}

      <NativeDialog open={confirming} onClose={() => setConfirming(false)}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Delete this {def.singular}?
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          This can't be undone.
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
    </>
  );
}

function ChildSection({ parent, parentId, child }: { parent: ResourceDef; parentId: string; child: ChildDef }) {
  const def = RESOURCES[child.resource];
  const list = useQuery({
    queryKey: [def.path, "children", parent.path, parentId],
    queryFn: () => api<Row[]>("GET", `/${parent.path}/${parentId}/${def.path}`),
  });
  const refs = useLookups(refKeysOf(def, child.parentField));
  return (
    <Box sx={{ mb: 3 }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 1.5 }}>
        <Typography variant="h6" component="h2">
          {def.plural}
        </Typography>
        {child.addLabel && (
          <Button size="small" onClick={() => navigate(`/${def.path}/new?${child.parentField}=${encodeURIComponent(parentId)}`)}>
            {child.addLabel}
          </Button>
        )}
      </Box>
      {list.isPending || refs.pending ? (
        <Busy rows={2} />
      ) : list.isError ? (
        <Alert severity="error" data-testid={`${def.path}-alert`}>
          {errorMessage(list.error)}
        </Alert>
      ) : list.data.length === 0 ? (
        <Typography data-testid={`${def.path}-empty`} color="text.secondary" sx={{ fontStyle: "italic" }}>
          None yet.
        </Typography>
      ) : (
        <DataTable def={def} rows={list.data} lookups={refs.lookups} omit={child.parentField} />
      )}
    </Box>
  );
}

/* ================= forms ================= */

type Values = Record<string, string>;

function buildPayload(
  def: ResourceDef,
  values: Values,
  mode: "new" | "edit",
): { payload?: Record<string, unknown>; errors: Record<string, string> } {
  const payload: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const f of formFields(def)) {
    if (mode === "edit" && f.fixed) continue;
    const raw = values[f.name] ?? "";
    const trimmed = raw.trim();
    if (trimmed === "" && !f.required) {
      if (mode === "edit") payload[f.name] = null;
      continue;
    }
    if (f.kind === "int" || f.kind === "number") {
      if (trimmed === "") errors[f.name] = "Required";
      else if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(trimmed))
        errors[f.name] = f.kind === "int" ? "Must be a whole number" : "Must be a number";
      else payload[f.name] = Number(trimmed);
      continue;
    }
    if ((f.kind === "enum" || f.kind === "ref") && trimmed === "") continue;
    payload[f.name] = raw;
  }
  const schema = mode === "edit" ? def.patchSchema : def.createSchema;
  if (!schema) return { errors: { "": "This can't be changed" } };
  const result = schema.safeParse(payload);
  if (!result.success) {
    for (const [k, msg] of Object.entries(fieldErrors(result.error))) if (!(k in errors)) errors[k] = msg;
  }
  if (Object.keys(errors).length || !result.success) return { errors };
  return { payload: result.data as Record<string, unknown>, errors };
}

function useRefOptions(def: ResourceDef): Record<string, Option[]> {
  const refs = useLookups(refKeysOf(def));
  const out: Record<string, Option[]> = {};
  for (const f of def.fields) {
    const ref = f.kind === "ref" ? f.ref : undefined;
    if (ref) {
      const names = refs.lookups[ref];
      out[f.name] = (refs.rows[ref] ?? []).map((r) => ({ value: r.id, label: names?.get(r.id) ?? r.id }));
    }
  }
  return out;
}

function FormBody({
  def,
  mode,
  values,
  setValue,
  errors,
  formError,
  pending,
  onSubmit,
  fixedRow,
  lookups,
}: {
  def: ResourceDef;
  mode: "new" | "edit";
  values: Values;
  setValue: (field: string, value: string) => void;
  errors: Record<string, string>;
  formError: string | null;
  pending: boolean;
  onSubmit: () => void;
  fixedRow?: Row;
  lookups: Lookups;
}) {
  const options = useRefOptions(def);
  return (
    <Paper
      component="form"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit();
      }}
      sx={{ p: 3, display: "flex", flexDirection: "column", gap: 2.5, maxWidth: 640 }}
    >
      {formFields(def).map((f) => {
        if (mode === "edit" && f.fixed && fixedRow) {
          const id = `${def.path}-field-${f.name}`;
          return (
            <Box key={f.name} sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
              <Label htmlFor={id}>{fieldLabel(f)}</Label>
              <Typography id={id} data-testid={id}>
                {formatValue(f, fixedRow[f.name], lookups)}
              </Typography>
            </Box>
          );
        }
        return (
          <FieldControl
            key={f.name}
            def={def}
            field={f}
            value={values[f.name] ?? ""}
            onChange={(v) => setValue(f.name, v)}
            error={errors[f.name]}
            options={options[f.name]}
          />
        );
      })}
      {formError && (
        <Alert severity="error" data-testid={`${def.path}-form-error`}>
          {formError}
        </Alert>
      )}
      <Stack direction="row" spacing={1}>
        <Button type="submit" variant="contained" data-testid={`${def.path}-submit`} disabled={pending}>
          {mode === "new" ? "Create" : "Save"}
        </Button>
        <Button onClick={() => window.history.back()}>Cancel</Button>
      </Stack>
    </Paper>
  );
}

export function NewPage({ def }: { def: ResourceDef }) {
  const qc = useQueryClient();
  const { search } = useLocation();
  const values = useNewFormStore((s) => s.drafts[def.key]) ?? NO_VALUES;
  const setField = useNewFormStore((s) => s.setField);
  const clear = useNewFormStore((s) => s.clear);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const searchKey = search.toString();
  useEffect(() => {
    const params = new URLSearchParams(searchKey);
    for (const f of formFields(def)) {
      const v = params.get(f.name);
      if (v) setField(def.key, f.name, v);
    }
  }, [def, searchKey, setField]);

  const create = useMutation({
    mutationFn: (payload: Record<string, unknown>) => api<Row>("POST", `/${def.path}`, payload),
    onSuccess: (row) => {
      clear(def.key);
      qc.setQueryData([def.path, "one", row.id], row);
      navigate(`/${def.path}/${row.id}`);
      void qc.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "one" && q.queryKey[2] === row.id),
      });
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const onSubmit = () => {
    setFormError(null);
    const { payload, errors: errs } = buildPayload(def, values, "new");
    setErrors(errs);
    if (!payload) {
      if (errs[""]) setFormError(errs[""]);
      return;
    }
    create.mutate(payload);
  };

  return (
    <>
      <PageHeader title={`New ${def.singular}`} />
      <FormBody
        def={def}
        mode="new"
        values={values}
        setValue={(f, v) => setField(def.key, f, v)}
        errors={errors}
        formError={formError}
        pending={create.isPending}
        onSubmit={onSubmit}
        lookups={{}}
      />
    </>
  );
}

function toFormValues(def: ResourceDef, row: Row): Values {
  const out: Values = {};
  for (const f of formFields(def)) {
    const v = row[f.name];
    out[f.name] = v === null || v === undefined ? "" : String(v);
  }
  return out;
}

export function EditPage({ def, id }: { def: ResourceDef; id: string }) {
  const row = useQuery({
    queryKey: [def.path, "one", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
  });
  const refs = useLookups(refKeysOf(def));
  const title = `Edit ${def.singular}`;
  if (row.isPending || refs.pending) {
    return (
      <>
        <PageHeader title={title} />
        <Busy rows={5} />
      </>
    );
  }
  if (row.isError) {
    return (
      <>
        <PageHeader title={title} />
        <Alert severity="error" data-testid={`${def.path}-alert`}>
          {errorMessage(row.error)}
        </Alert>
      </>
    );
  }
  return <EditForm def={def} id={id} row={row.data} lookups={refs.lookups} title={title} />;
}

function EditForm({ def, id, row, lookups, title }: { def: ResourceDef; id: string; row: Row; lookups: Lookups; title: string }) {
  const qc = useQueryClient();
  const [values, setValues] = useState<Values>(() => toFormValues(def, row));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) => api<Row>("PATCH", `/${def.path}/${id}`, payload),
    onSuccess: (updated) => {
      qc.setQueryData([def.path, "one", id], updated);
      navigate(`/${def.path}/${id}`);
      void qc.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "one" && q.queryKey[2] === id),
      });
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const onSubmit = () => {
    setFormError(null);
    const { payload, errors: errs } = buildPayload(def, values, "edit");
    setErrors(errs);
    if (!payload) {
      if (errs[""]) setFormError(errs[""]);
      return;
    }
    save.mutate(payload);
  };

  return (
    <>
      <PageHeader title={title} />
      <FormBody
        def={def}
        mode="edit"
        values={values}
        setValue={(f, v) => setValues((s) => ({ ...s, [f]: v }))}
        errors={errors}
        formError={formError}
        pending={save.isPending}
        onSubmit={onSubmit}
        fixedRow={row}
        lookups={lookups}
      />
    </>
  );
}
