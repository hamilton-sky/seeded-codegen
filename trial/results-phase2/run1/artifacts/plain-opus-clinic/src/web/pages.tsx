import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import { api, errorMessage, fetchAll } from "./api.ts";
import type { Page, Row } from "./api.ts";
import { AppLink, navigate, useUrl } from "./router.tsx";
import { fieldLabel, labelOf } from "./resources.ts";
import type { FieldSpec, ResourceSpec } from "./resources.ts";
import { useAppointmentFilters, useDrafts } from "./stores.ts";
import {
  ConfirmDelete,
  ErrorAlert,
  FieldValue,
  Loading,
  Pagination,
  SelectControl,
  TextAreaControl,
  TextControl,
  useRefs,
} from "./ui.tsx";

const PAGE_SIZE = 20;
const FILTER_KEYS = ["practitionerId", "patientId", "status", "startsAt.gte", "startsAt.lt"] as const;

function Header({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2, gap: 2, flexWrap: "wrap" }}>
      <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
        {title}
      </Typography>
      <Stack direction="row" spacing={1}>
        {children}
      </Stack>
    </Stack>
  );
}

/* ---------- List ---------- */

function AppointmentFilters({ applied }: { applied: Record<string, string> }) {
  const { draft, setField, reset } = useAppointmentFilters();
  const appliedKey = JSON.stringify(applied);
  useEffect(() => {
    reset(applied);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedKey]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const qs = new URLSearchParams();
    for (const k of FILTER_KEYS) {
      const v = (draft[k] ?? "").trim();
      if (v) qs.set(k, v);
    }
    const s = qs.toString();
    navigate(`/ui/appointments${s ? `?${s}` : ""}`);
  };
  const clear = () => {
    reset({});
    navigate("/ui/appointments");
  };
  const control = (key: string, testid: string, label: string) => (
    <TextControl id={testid} label={label} value={draft[key] ?? ""} onChange={(v) => setField(key, v)} />
  );
  return (
    <Paper component="form" onSubmit={onSubmit} variant="outlined" sx={{ p: 2, mb: 2 }}>
      <Box
        sx={{
          display: "grid",
          gap: 2,
          gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "repeat(5, 1fr)" },
        }}
      >
        {control("practitionerId", "appointments-filter-practitionerId", "Practitioner")}
        {control("patientId", "appointments-filter-patientId", "Patient")}
        {control("status", "appointments-filter-status", "Status")}
        {control("startsAt.gte", "appointments-filter-startsAt-min", "Starts at from")}
        {control("startsAt.lt", "appointments-filter-startsAt-max", "Starts at to")}
      </Box>
      <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
        <Button type="submit" variant="contained">
          Apply
        </Button>
        <Button type="button" data-testid="appointments-clear-filters" onClick={clear}>
          Clear
        </Button>
      </Stack>
    </Paper>
  );
}

export function ListPage({ spec }: { spec: ResourceSpec }) {
  const { query } = useUrl();
  const params = new URLSearchParams(query);
  const page = Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1);
  const applied: Record<string, string> = {};
  const apiQs = new URLSearchParams();
  if (spec.paged) {
    for (const k of FILTER_KEYS) {
      const v = params.get(k);
      if (v) {
        applied[k] = v;
        apiQs.set(k, v);
      }
    }
    apiQs.set("limit", String(PAGE_SIZE));
    apiQs.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const key = apiQs.toString();
  const list = useQuery<Page>({
    queryKey: [spec.path, "list", key],
    queryFn: () => (spec.paged ? api<Page>("GET", `/${spec.path}?${key}`) : fetchAll(spec.path)),
  });
  const refs = useRefs(spec);
  const columns = spec.fields.filter((f) => f.kind !== "textarea");
  const filtered = Object.keys(applied).length > 0;

  const goPage = (p: number) => {
    const next = new URLSearchParams(query);
    next.set("page", String(p));
    navigate(`/ui/${spec.path}?${next.toString()}`);
  };

  let body: ReactNode;
  if (list.isPending || refs.pending) {
    body = <Loading />;
  } else if (list.isError) {
    body = <ErrorAlert res={spec.path} message={errorMessage(list.error)} />;
  } else if (list.data.items.length === 0) {
    body = (
      <Paper data-testid={`${spec.path}-empty`} variant="outlined" sx={{ p: 4, textAlign: "center" }}>
        <Typography sx={{ mb: filtered ? 2 : 0 }}>
          {filtered
            ? `No ${spec.plural.toLowerCase()} match these filters.`
            : page > 1
              ? "Nothing on this page."
              : `No ${spec.plural.toLowerCase()} yet.`}
        </Typography>
        {filtered ? (
          <Button variant="outlined" onClick={() => navigate(`/ui/${spec.path}`)}>
            Clear filters
          </Button>
        ) : null}
      </Paper>
    );
  } else {
    const pages = Math.max(1, Math.ceil(list.data.total / PAGE_SIZE));
    body = (
      <>
        <TableContainer component={Paper}>
          <Table data-testid={`${spec.path}-table`} size="small">
            <TableHead>
              <TableRow>
                {columns.map((f) => (
                  <TableCell key={f.name} sx={{ fontWeight: 700 }}>
                    {fieldLabel(f)}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {list.data.items.map((row) => (
                <TableRow key={row.id} data-testid={`${spec.path}-row-${row.id}`} hover>
                  {columns.map((f, i) => (
                    <TableCell key={f.name}>
                      {i === 0 ? (
                        <AppLink to={`/ui/${spec.path}/${row.id}`}>
                          <FieldValue field={f} row={row} refs={refs} />
                        </AppLink>
                      ) : (
                        <FieldValue field={f} row={row} refs={refs} />
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        {spec.paged ? <Pagination res={spec.path} page={page} pages={pages} onPage={goPage} /> : null}
      </>
    );
  }

  return (
    <>
      <Header title={spec.plural}>
        <Button variant="contained" data-testid={`${spec.path}-new`} onClick={() => navigate(`/ui/${spec.path}/new`)}>
          New
        </Button>
      </Header>
      {spec.paged ? <AppointmentFilters applied={applied} /> : null}
      {body}
    </>
  );
}

/* ---------- Detail ---------- */

export function DetailPage({ spec, id }: { spec: ResourceSpec; id: string }) {
  const qc = useQueryClient();
  const one = useQuery<Row>({
    queryKey: [spec.path, "one", id],
    queryFn: () => api<Row>("GET", `/${spec.path}/${encodeURIComponent(id)}`),
  });
  const refs = useRefs(spec);
  const [alert, setAlert] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/${spec.path}/${encodeURIComponent(id)}`),
    onSuccess: () => {
      setConfirming(false);
      navigate(`/ui/${spec.path}`);
      qc.removeQueries({ queryKey: [spec.path, "one", id] });
      void qc.invalidateQueries({ queryKey: [spec.path, "list"] });
    },
    onError: (e) => {
      setConfirming(false);
      setAlert(errorMessage(e));
    },
  });

  const act = useMutation({
    mutationFn: (action: string) => api<Row>("POST", `/${spec.path}/${encodeURIComponent(id)}/${action}`),
    onSuccess: (row) => {
      qc.setQueryData([spec.path, "one", id], row);
      void qc.invalidateQueries({ queryKey: [spec.path, "list"] });
      setAlert(null);
    },
    onError: (e) => setAlert(errorMessage(e)),
  });

  if (one.isPending || refs.pending) return <Loading rows={6} />;
  if (one.isError) {
    return (
      <>
        <Header title={labelOf(spec.singular)} />
        <ErrorAlert res={spec.path} message={errorMessage(one.error)} />
        <AppLink to={`/ui/${spec.path}`}>Back to {spec.plural.toLowerCase()}</AppLink>
      </>
    );
  }
  const row = one.data;
  const title = spec.path === "appointments" ? `Appointment` : spec.display(row);

  return (
    <>
      <Header title={title}>
        <Button variant="outlined" data-testid={`${spec.path}-edit`} onClick={() => navigate(`/ui/${spec.path}/${id}/edit`)}>
          Edit
        </Button>
        {spec.canDelete ? (
          <Button variant="outlined" color="error" data-testid={`${spec.path}-delete`} onClick={() => setConfirming(true)}>
            Delete
          </Button>
        ) : null}
      </Header>
      {alert ? <ErrorAlert res={spec.path} message={alert} /> : null}
      <Paper variant="outlined" sx={{ p: 3 }}>
        <dl className="detail-list" data-testid={`${spec.path}-detail`}>
          <dt>Id</dt>
          <dd>{row.id}</dd>
          {spec.fields.map((f) => [
            <dt key={`${f.name}-dt`}>{fieldLabel(f)}</dt>,
            <dd key={`${f.name}-dd`}>
              <FieldValue field={f} row={row} refs={refs} />
            </dd>,
          ])}
        </dl>
      </Paper>
      {spec.actions.length > 0 ? (
        <Stack direction="row" sx={{ mt: 2, flexWrap: "wrap", gap: 1 }}>
          {spec.actions.map((a) => (
            <Button
              key={a}
              variant={a === "cancel" ? "outlined" : "contained"}
              color={a === "cancel" ? "error" : a === "no-show" ? "warning" : "primary"}
              data-testid={`${spec.path}-action-${a}`}
              disabled={act.isPending}
              onClick={() => act.mutate(a)}
            >
              {labelOf(a)}
            </Button>
          ))}
        </Stack>
      ) : null}
      <Box sx={{ mt: 3 }}>
        <AppLink to={`/ui/${spec.path}`}>Back to {spec.plural.toLowerCase()}</AppLink>
      </Box>
      {spec.canDelete ? (
        <ConfirmDelete
          res={spec.path}
          open={confirming}
          title={spec.display(row)}
          pending={del.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={() => del.mutate()}
        />
      ) : null}
    </>
  );
}

/* ---------- Forms ---------- */

function initialValues(spec: ResourceSpec, row?: Row): Record<string, string> {
  const values: Record<string, string> = {};
  for (const f of spec.fields) {
    if (!f.input) continue;
    const v = row?.[f.name];
    values[f.name] = v === null || v === undefined ? "" : String(v);
  }
  return values;
}

function toValue(f: FieldSpec, raw: string, isEdit: boolean): unknown {
  if (raw.trim() === "") return isEdit ? null : undefined;
  if (f.kind === "int") return /^-?\d+$/.test(raw.trim()) ? Number(raw.trim()) : raw;
  return raw;
}

function ResourceForm({ spec, row }: { spec: ResourceSpec; row?: Row }) {
  const qc = useQueryClient();
  const isEdit = row !== undefined;
  const rowId = row?.id ?? "";
  const formKey = isEdit ? `${spec.path}:edit:${rowId}` : `${spec.path}:new`;
  const initial = initialValues(spec, row);
  const draft = useDrafts((s) => s.drafts[formKey]);
  const setField = useDrafts((s) => s.setField);
  const clear = useDrafts((s) => s.clear);
  const values = draft ?? initial;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const refs = useRefs(spec);

  useEffect(() => {
    if (!isEdit) return;
    return () => clear(formKey);
  }, [isEdit, formKey, clear]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      isEdit ? api<Row>("PATCH", `/${spec.path}/${encodeURIComponent(rowId)}`, body) : api<Row>("POST", `/${spec.path}`, body),
    onSuccess: (saved) => {
      clear(formKey);
      qc.setQueryData([spec.path, "one", saved.id], saved);
      void qc.invalidateQueries({ queryKey: [spec.path, "list"] });
      navigate(`/ui/${spec.path}/${saved.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const body: Record<string, unknown> = {};
    for (const f of spec.fields) {
      if (!f.input) continue;
      const raw = values[f.name] ?? "";
      if (isEdit && raw === initial[f.name]) continue;
      const v = toValue(f, raw, isEdit);
      if (v !== undefined) body[f.name] = v;
    }
    const parsed = (isEdit ? spec.updateSchema : spec.createSchema).safeParse(body);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      let general: string | null = null;
      for (const issue of parsed.error.issues) {
        const k = issue.path.length > 0 ? String(issue.path[0]) : "";
        if (k && spec.fields.some((f) => f.name === k)) {
          if (!next[k]) next[k] = issue.message;
        } else if (!general) {
          general = issue.message;
        }
      }
      setErrors(next);
      setFormError(general);
      return;
    }
    setErrors({});
    save.mutate(body);
  };

  const control = (f: FieldSpec) => {
    const id = `${spec.path}-field-${f.name}`;
    const props = {
      id,
      label: fieldLabel(f),
      value: values[f.name] ?? "",
      onChange: (v: string) => setField(formKey, f.name, v, initial),
      error: errors[f.name],
    };
    switch (f.kind) {
      case "textarea":
        return <TextAreaControl key={f.name} {...props} />;
      case "email":
        return <TextControl key={f.name} {...props} type="email" />;
      case "enum":
        return (
          <SelectControl key={f.name} {...props} options={(f.options ?? []).map((o) => ({ value: o, text: o }))} />
        );
      case "ref":
        return (
          <SelectControl
            key={f.name}
            {...props}
            options={f.ref ? refs.rows(f.ref).map((r) => ({ value: r.id, text: refs.name(f.ref!, r.id) })) : []}
          />
        );
      default:
        return <TextControl key={f.name} {...props} />;
    }
  };

  return (
    <Paper component="form" noValidate onSubmit={onSubmit} variant="outlined" sx={{ p: 3 }}>
      <Stack spacing={2.5}>
        {formError ? (
          <Alert severity="error" data-testid={`${spec.path}-form-error`}>
            {formError}
          </Alert>
        ) : null}
        {spec.fields.filter((f) => f.input).map(control)}
        {spec.fields.some((f) => f.kind === "datetime" && f.input) ? (
          <Typography variant="caption" className="muted">
            Give times with their zone, like 2031-04-10T10:30:00+01:00 or 2031-04-10T09:30:00Z. Times are shown in Lisbon time.
          </Typography>
        ) : null}
        <Stack direction="row" spacing={1}>
          <Button type="submit" variant="contained" data-testid={`${spec.path}-submit`} disabled={save.isPending}>
            {isEdit ? "Save" : "Create"}
          </Button>
          <Button
            type="button"
            onClick={() => navigate(isEdit ? `/ui/${spec.path}/${rowId}` : `/ui/${spec.path}`)}
          >
            Cancel
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
}

export function FormPage({ spec, id }: { spec: ResourceSpec; id?: string }) {
  const one = useQuery<Row>({
    queryKey: [spec.path, "one", id],
    queryFn: () => api<Row>("GET", `/${spec.path}/${encodeURIComponent(id ?? "")}`),
    enabled: id !== undefined,
  });
  const title = id === undefined ? `New ${spec.singular}` : `Edit ${spec.singular}`;
  if (id === undefined) {
    return (
      <>
        <Header title={title} />
        <ResourceForm spec={spec} />
      </>
    );
  }
  if (one.isPending) return <Loading rows={5} />;
  if (one.isError) {
    return (
      <>
        <Header title={title} />
        <ErrorAlert res={spec.path} message={errorMessage(one.error)} />
      </>
    );
  }
  return (
    <>
      <Header title={title} />
      <ResourceForm key={one.data.id} spec={spec} row={one.data} />
    </>
  );
}
