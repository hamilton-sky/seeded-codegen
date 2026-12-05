import { Fragment, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from "@mui/material";
import { api, displayOf, fetchAll, formatValue, navigate, useFormDrafts, useLocation, useLookups } from "./lib";
import type { Lookup, Row } from "./lib";
import { Busy, ConfirmDelete, DataTable, PageAlert, PageHeader } from "./ui";
import { resources } from "./resources";
import type { FormField, Resource } from "./resources";

/** After a change: refresh every cached read except the row the server just returned. */
export function refreshAllBut(qc: QueryClient, path: string, id: string) {
  void qc.invalidateQueries({
    predicate: (q) => !(q.queryKey[0] === "row" && q.queryKey[1] === path && q.queryKey[2] === id),
  });
}

/* ---------------- List ---------------- */

export function ListPage({ res }: { res: Resource }) {
  const list = useQuery({ queryKey: ["all", res.path], queryFn: () => fetchAll(res.path) });
  const refs = useLookups(res.refs);
  let content;
  if (list.isPending || refs.pending) content = <Busy />;
  else if (list.isError) content = <PageAlert testId={`${res.path}-alert`} message={list.error.message} />;
  else if (list.data.length === 0)
    content = (
      <Paper variant="outlined" data-testid={`${res.path}-empty`} sx={{ p: 4, textAlign: "center" }}>
        <Typography variant="h6" component="p">
          No {res.title.toLowerCase()} yet
        </Typography>
        <Typography color="text.secondary">Use New to add the first {res.singular}.</Typography>
      </Paper>
    );
  else content = <DataTable path={res.path} columns={res.columns} rows={list.data} lookup={refs.lookup} />;
  return (
    <Stack spacing={3}>
      <PageHeader
        title={res.title}
        subtitle={res.intro}
        actions={
          <Button variant="contained" data-testid={`${res.path}-new`} onClick={() => navigate(`/ui/${res.path}/new`)}>
            New
          </Button>
        }
      />
      {content}
    </Stack>
  );
}

/* ---------------- Detail ---------------- */

function DetailList({ res, row, lookup }: { res: Resource; row: Row; lookup: Lookup }) {
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
      <Box
        component="dl"
        data-testid={`${res.path}-detail`}
        sx={{
          m: 0,
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "180px 1fr" },
          columnGap: 3,
          rowGap: { xs: 0.5, sm: 1.5 },
          "& dt": { color: "text.secondary", fontWeight: 600, mt: { xs: 1.5, sm: 0 } },
          "& dd": { m: 0, minWidth: 0, wordBreak: "break-word" },
        }}
      >
        <dt>Id</dt>
        <dd>{row.id}</dd>
        {res.detail.map((c) => (
          <Fragment key={c.field}>
            <dt>{c.label}</dt>
            <dd>{c.render ? c.render(row, lookup) : formatValue(row[c.field])}</dd>
          </Fragment>
        ))}
      </Box>
    </Paper>
  );
}

function ProposalReviews({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["proposal-reviews", id], queryFn: () => api<Row[]>("GET", `/proposals/${id}/reviews`) });
  const reviews = resources.reviews;
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
        <Typography variant="h6" component="h2">
          Scores
        </Typography>
        <Button variant="outlined" onClick={() => navigate(`/ui/reviews/new?proposalId=${encodeURIComponent(id)}`)}>
          Add a score
        </Button>
      </Stack>
      {q.isPending ? (
        <Busy />
      ) : q.isError ? (
        <Alert severity="error">{q.error.message}</Alert>
      ) : (
        <>
          <DataTable
            path="reviews"
            columns={reviews.columns.filter((c) => c.field !== "proposalId")}
            rows={q.data}
            lookup={(_p, v) => formatValue(v)}
          />
          {q.data.length === 0 && <Typography color="text.secondary">No scores yet.</Typography>}
        </>
      )}
    </Stack>
  );
}

export function DetailPage({ res, id }: { res: Resource; id: string }) {
  const qc = useQueryClient();
  const rowQ = useQuery({ queryKey: ["row", res.path, id], queryFn: () => api<Row>("GET", `/${res.path}/${id}`) });
  const refs = useLookups(res.refs);
  const [alert, setAlert] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/${res.path}/${id}`),
    onSuccess: () => {
      setConfirming(false);
      navigate(`/ui/${res.path}`);
      refreshAllBut(qc, res.path, id);
    },
    onError: (e) => {
      setConfirming(false);
      setAlert(e.message);
    },
  });

  const act = useMutation({
    mutationFn: (action: string) => api<Row>("POST", `/${res.path}/${id}/${action}`),
    onMutate: () => setAlert(null),
    onSuccess: (row) => {
      qc.setQueryData(["row", res.path, id], row);
      refreshAllBut(qc, res.path, id);
    },
    onError: (e) => setAlert(e.message),
  });

  if (rowQ.isPending || refs.pending) return <Busy />;
  if (rowQ.isError)
    return (
      <Stack spacing={3}>
        <PageHeader title={`${res.singular[0].toUpperCase()}${res.singular.slice(1)} not found`} />
        <PageAlert testId={`${res.path}-alert`} message={rowQ.error.message} />
        <Box>
          <Button onClick={() => navigate(`/ui/${res.path}`)}>Back to {res.title.toLowerCase()}</Button>
        </Box>
      </Stack>
    );
  const row = rowQ.data;
  return (
    <Stack spacing={3}>
      <PageHeader
        title={displayOf(res.path, row)}
        subtitle={res.title.replace(/s$/, "")}
        actions={
          <>
            <Button variant="outlined" data-testid={`${res.path}-edit`} onClick={() => navigate(`/ui/${res.path}/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="outlined" color="error" data-testid={`${res.path}-delete`} onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />
      {alert && <PageAlert testId={`${res.path}-alert`} message={alert} />}
      {res.actions && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
            <Typography color="text.secondary" sx={{ mr: 1 }}>
              Move this {res.singular}:
            </Typography>
            {res.actions.map((a) => (
              <Button
                key={a.action}
                variant={a.action === "fund" ? "contained" : "outlined"}
                color={a.action === "decline" || a.action === "withdraw" ? "secondary" : "primary"}
                data-testid={`${res.path}-action-${a.action}`}
                disabled={act.isPending}
                onClick={() => act.mutate(a.action)}
              >
                {a.label}
              </Button>
            ))}
          </Stack>
        </Paper>
      )}
      <DetailList res={res} row={row} lookup={refs.lookup} />
      {res.path === "proposals" && <ProposalReviews id={id} />}
      <ConfirmDelete
        path={res.path}
        open={confirming}
        what={`this ${res.singular}`}
        pending={del.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => del.mutate()}
      />
    </Stack>
  );
}

/* ---------------- Forms ---------------- */

type Values = Record<string, string>;

function toValues(res: Resource, row: Row): Values {
  const v: Values = {};
  for (const f of res.form) v[f.field] = formatValue(row[f.field]);
  return v;
}

function FieldControl({
  res,
  f,
  value,
  error,
  onChange,
  options,
  fixedText,
}: {
  res: Resource;
  f: FormField;
  value: string;
  error?: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  fixedText?: string;
}) {
  const id = `${res.path}-field-${f.field}`;
  if (fixedText !== undefined) {
    return (
      <Box>
        <Typography variant="caption" color="text.secondary" component="div">
          {f.label}
        </Typography>
        <Typography id={id} data-testid={id}>
          {fixedText}
        </Typography>
      </Box>
    );
  }
  const errorEl = error ? (
    <Typography id={`${id}-error`} variant="body2" color="error" sx={{ mt: 0.5, ml: 1.5 }}>
      {error}
    </Typography>
  ) : null;
  if (f.kind === "ref") {
    return (
      <Box>
        <TextField
          select
          fullWidth
          id={id}
          label={f.label}
          value={value}
          error={!!error}
          onChange={(e) => onChange(e.target.value)}
          slotProps={{ select: { native: true }, inputLabel: { shrink: true }, htmlInput: { "data-testid": id } }}
        >
          <option value=""></option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </TextField>
        {errorEl}
      </Box>
    );
  }
  const multiline = f.kind === "textarea";
  return (
    <Box>
      <TextField
        fullWidth
        id={id}
        label={f.label}
        value={value}
        error={!!error}
        multiline={multiline}
        minRows={multiline ? 8 : undefined}
        maxRows={multiline ? 24 : undefined}
        type={multiline ? undefined : "text"}
        onChange={(e) => onChange(e.target.value)}
        slotProps={{ htmlInput: { "data-testid": id } }}
      />
      {errorEl}
    </Box>
  );
}

function FormView({
  res,
  editing,
  values,
  setValue,
  onSaved,
}: {
  res: Resource;
  editing?: Row;
  values: Values;
  setValue: (field: string, v: string) => void;
  onSaved: () => void;
}) {
  const qc = useQueryClient();
  const refs = useLookups(res.form.flatMap((f) => (f.ref ? [f.ref] : [])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editing ? api<Row>("PATCH", `/${res.path}/${editing.id}`, payload) : api<Row>("POST", `/${res.path}`, payload),
    onSuccess: (row) => {
      qc.setQueryData(["row", res.path, row.id], row);
      refreshAllBut(qc, res.path, row.id);
      onSaved();
      navigate(`/ui/${res.path}/${row.id}`);
    },
    onError: (e) => setFormError(e.message),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const payload: Record<string, unknown> = {};
    const errs: Record<string, string> = {};
    for (const f of res.form) {
      if (editing && f.fixedOnEdit) continue;
      const raw = values[f.field] ?? "";
      if (f.kind === "number") {
        const t = raw.trim();
        if (!t) errs[f.field] = `${f.label} is required`;
        else if (!/^-?\d+(\.\d+)?$/.test(t)) errs[f.field] = `${f.label} must be a number`;
        else payload[f.field] = Number(t);
      } else if (raw === "" && f.optional) {
        payload[f.field] = editing ? null : undefined;
      } else {
        payload[f.field] = raw;
      }
    }
    const parsed = (editing ? res.update : res.create).safeParse(payload);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const k = issue.path.length ? String(issue.path[0]) : "";
        if (k && !errs[k]) errs[k] = issue.message;
        else if (!k) setFormError(issue.message);
      }
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0 || !parsed.success) return;
    save.mutate(payload);
  }

  if (refs.pending) return <Busy />;
  const back = editing ? `/ui/${res.path}/${editing.id}` : `/ui/${res.path}`;
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
      <Box component="form" noValidate onSubmit={submit}>
        <Stack spacing={2.5}>
          {formError && (
            <Alert severity="error" data-testid={`${res.path}-form-error`}>
              {formError}
            </Alert>
          )}
          {res.form.map((f) => (
            <FieldControl
              key={f.field}
              res={res}
              f={f}
              value={values[f.field] ?? ""}
              error={errors[f.field]}
              onChange={(v) => setValue(f.field, v)}
              options={f.ref ? refs.rowsOf(f.ref).map((r) => ({ value: r.id, label: displayOf(f.ref ?? "", r) })) : []}
              fixedText={editing && f.fixedOnEdit ? refs.lookup(f.ref ?? "", editing[f.field]) : undefined}
            />
          ))}
          <Stack direction="row" spacing={1}>
            <Button type="submit" variant="contained" data-testid={`${res.path}-submit`} disabled={save.isPending}>
              {editing ? "Save" : "Create"}
            </Button>
            <Button onClick={() => navigate(back)}>Cancel</Button>
          </Stack>
        </Stack>
      </Box>
    </Paper>
  );
}

function NewForm({ res }: { res: Resource }) {
  const values = useFormDrafts((s) => s.drafts[res.path]) ?? {};
  const setField = useFormDrafts((s) => s.setField);
  const clear = useFormDrafts((s) => s.clear);
  const { search } = useLocation();
  useEffect(() => {
    const sp = new URLSearchParams(search);
    for (const f of res.form) {
      const v = sp.get(f.field);
      if (v) setField(res.path, f.field, v);
    }
  }, [search, res, setField]);
  return (
    <FormView res={res} values={values} setValue={(field, v) => setField(res.path, field, v)} onSaved={() => clear(res.path)} />
  );
}

function EditForm({ res, row }: { res: Resource; row: Row }) {
  const [values, setValues] = useState<Values>(() => toValues(res, row));
  return (
    <FormView
      res={res}
      editing={row}
      values={values}
      setValue={(field, v) => setValues((s) => ({ ...s, [field]: v }))}
      onSaved={() => {}}
    />
  );
}

export function FormPage({ res, id }: { res: Resource; id?: string }) {
  const rowQ = useQuery({
    queryKey: ["row", res.path, id],
    queryFn: () => api<Row>("GET", `/${res.path}/${id}`),
    enabled: !!id,
  });
  const title = id ? `Edit ${res.singular}` : `New ${res.singular}`;
  let body;
  if (!id) body = <NewForm res={res} />;
  else if (rowQ.isPending) body = <Busy />;
  else if (rowQ.isError) body = <PageAlert testId={`${res.path}-alert`} message={rowQ.error.message} />;
  else body = <EditForm res={res} row={rowQ.data} />;
  return (
    <Stack spacing={3} sx={{ maxWidth: 760 }}>
      <PageHeader title={title} />
      {body}
    </Stack>
  );
}
