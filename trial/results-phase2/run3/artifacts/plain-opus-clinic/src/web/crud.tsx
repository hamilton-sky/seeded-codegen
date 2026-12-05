import { useState, type ReactNode } from "react";
import { create } from "zustand";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import {
  Box,
  Button,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  Alert,
} from "@mui/material";
import { fieldErrors } from "../shared/common.ts";
import { api, errorMessage } from "./api.ts";
import { Link, navigate } from "./router.tsx";
import {
  Busy,
  Card,
  ConfirmDelete,
  DetailList,
  ErrorAlert,
  FormField,
  NavButton,
  PageHeader,
  type FieldSpec,
} from "./ui.tsx";

/* ---------- per-page draft stores (UI state the server never sees) ---------- */

interface DraftState {
  drafts: Record<string, Record<string, string>>;
  setField: (key: string, field: string, value: string) => void;
  reset: (key: string) => void;
}

export function createDraftStore() {
  return create<DraftState>((set) => ({
    drafts: {},
    setField: (key, field, value) =>
      set((s) => ({ drafts: { ...s.drafts, [key]: { ...s.drafts[key], [field]: value } } })),
    reset: (key) =>
      set((s) => {
        const next = { ...s.drafts };
        delete next[key];
        return { drafts: next };
      }),
  }));
}
export type DraftStore = ReturnType<typeof createDraftStore>;

/* ---------- table ---------- */

export interface Column<T> {
  label: string;
  cell: (row: T) => ReactNode;
}

export function DataTable<T extends { id: string }>({
  path,
  rows,
  columns,
}: {
  path: string;
  rows: T[];
  columns: Column<T>[];
}) {
  return (
    <TableContainer data-testid={`${path}-table`} sx={{ border: 1, borderColor: "divider", borderRadius: 3 }}>
      <Table size="medium">
        <TableHead>
          <TableRow>
            {columns.map((c) => (
              <TableCell key={c.label} sx={{ whiteSpace: "nowrap" }}>
                {c.label}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} data-testid={`${path}-row-${row.id}`} hover>
              {columns.map((c, i) => (
                <TableCell key={c.label}>
                  {i === 0 ? (
                    <Box
                      component={Link}
                      to={`/${path}/${row.id}`}
                      sx={{ color: "primary.main", fontWeight: 600, textDecoration: "none", "&:hover": { textDecoration: "underline" } }}
                    >
                      {c.cell(row)}
                    </Box>
                  ) : (
                    c.cell(row)
                  )}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/** A list of a resource answered as a plain array. */
export function SimpleList<T extends { id: string }>({
  path,
  title,
  columns,
  emptyText,
}: {
  path: string;
  title: string;
  columns: Column<T>[];
  emptyText: string;
}) {
  const q = useQuery({ queryKey: [path], queryFn: () => api<T[]>("GET", `/${path}`) });
  return (
    <>
      <PageHeader
        title={title}
        actions={
          <NavButton to={`/${path}/new`} testId={`${path}-new`}>
            New
          </NavButton>
        }
      />
      {q.isPending ? (
        <Busy />
      ) : q.isError ? (
        <ErrorAlert testId={`${path}-alert`} message={errorMessage(q.error)} />
      ) : q.data.length === 0 ? (
        <Card>
          <Box data-testid={`${path}-empty`} sx={{ textAlign: "center", py: 4 }}>
            <Typography sx={{ color: "text.secondary" }}>{emptyText}</Typography>
          </Box>
        </Card>
      ) : (
        <DataTable path={path} rows={q.data} columns={columns} />
      )}
    </>
  );
}

/* ---------- form ---------- */

export function ResourceForm<S extends z.ZodType>({
  path,
  title,
  fields,
  initial,
  draftKey,
  store,
  schema,
  toPayload,
  submitLabel,
  send,
  cancelTo,
}: {
  path: string;
  title: string;
  fields: FieldSpec[];
  initial: Record<string, string>;
  draftKey: string;
  store: DraftStore;
  schema: S;
  toPayload: (values: Record<string, string>) => Record<string, unknown>;
  submitLabel: "Create" | "Save";
  send: (payload: z.infer<S>) => Promise<{ id: string }>;
  cancelTo: string;
}) {
  const draft = store((s) => s.drafts[draftKey]);
  const setField = store((s) => s.setField);
  const reset = store((s) => s.reset);
  const values = { ...initial, ...draft };
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: send,
    onSuccess: (row) => {
      qc.setQueryData([path, row.id], row);
      void qc.invalidateQueries({ queryKey: [path] });
      reset(draftKey);
      navigate(`/${path}/${row.id}`);
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const payload = toPayload(values);
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      const fe = fieldErrors(parsed.error);
      const known = Object.fromEntries(Object.entries(fe).filter(([k]) => fields.some((f) => f.name === k)));
      setErrors(known);
      if (Object.keys(known).length === 0) setFormError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }
    setErrors({});
    mutation.mutate(payload as z.infer<S>);
  }

  return (
    <>
      <PageHeader title={title} />
      <Card>
        <Box component="form" noValidate onSubmit={submit} aria-label={title}>
          {formError && (
            <Alert severity="error" data-testid={`${path}-form-error`} role="alert" sx={{ mb: 2 }}>
              {formError}
            </Alert>
          )}
          <Stack spacing={2.5}>
            {fields.map((f) => (
              <FormField
                key={f.name}
                path={path}
                spec={f}
                value={values[f.name] ?? ""}
                error={errors[f.name]}
                onChange={(v) => {
                  setField(draftKey, f.name, v);
                  if (errors[f.name]) setErrors((prev) => ({ ...prev, [f.name]: "" }));
                }}
              />
            ))}
          </Stack>
          <Stack direction="row" spacing={1} sx={{ mt: 3 }}>
            <Button type="submit" variant="contained" data-testid={`${path}-submit`} disabled={mutation.isPending}>
              {submitLabel}
            </Button>
            <Button
              onClick={() => {
                reset(draftKey);
                navigate(cancelTo);
              }}
            >
              Cancel
            </Button>
          </Stack>
        </Box>
      </Card>
    </>
  );
}

/* ---------- detail ---------- */

export function useRow<T>(path: string, id: string) {
  return useQuery({ queryKey: [path, id], queryFn: () => api<T>("GET", `/${path}/${id}`) });
}

export function DetailShell<T extends { id: string }>({
  path,
  title,
  query,
  items,
  canDelete,
  deleteNoun,
  actions,
  actionError,
  extra,
}: {
  path: string;
  title: (row: T) => string;
  query: ReturnType<typeof useRow<T>>;
  items: (row: T) => [string, ReactNode][];
  canDelete: boolean;
  deleteNoun?: string;
  actions?: (row: T) => ReactNode;
  actionError?: string | null;
  extra?: (row: T) => ReactNode;
}) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: (id: string) => api<void>("DELETE", `/${path}/${id}`),
    onSuccess: (_v, id) => {
      setConfirm(false);
      qc.setQueryData<T[]>([path], (old) => old?.filter((r) => r.id !== id));
      qc.removeQueries({ queryKey: [path, id] });
      void qc.invalidateQueries({ queryKey: [path] });
      navigate(`/${path}`);
    },
    onError: (err) => {
      setConfirm(false);
      setDeleteError(errorMessage(err));
    },
  });

  if (query.isPending) return <Busy rows={6} />;
  if (query.isError) {
    return (
      <>
        <PageHeader title="Not found" />
        <ErrorAlert testId={`${path}-alert`} message={errorMessage(query.error)} />
        <NavButton to={`/${path}`} variant="outlined">
          Back to the list
        </NavButton>
      </>
    );
  }
  const row = query.data;
  return (
    <>
      <PageHeader
        title={title(row)}
        actions={
          <>
            {actions?.(row)}
            <NavButton to={`/${path}/${row.id}/edit`} testId={`${path}-edit`} variant="outlined">
              Edit
            </NavButton>
            {canDelete && (
              <Button
                color="error"
                variant="outlined"
                data-testid={`${path}-delete`}
                onClick={() => {
                  setDeleteError(null);
                  setConfirm(true);
                }}
              >
                Delete
              </Button>
            )}
          </>
        }
      />
      <ErrorAlert testId={`${path}-alert`} message={deleteError ?? actionError ?? null} />
      <Card>
        <DetailList testId={`${path}-detail`} items={[["Id", row.id], ...items(row)]} />
      </Card>
      {extra?.(row)}
      {canDelete && (
        <ConfirmDelete
          open={confirm}
          title={`Delete this ${deleteNoun ?? "row"}?`}
          message="This cannot be undone."
          testId={`${path}-confirm-delete`}
          busy={del.isPending}
          onCancel={() => setConfirm(false)}
          onConfirm={() => del.mutate(row.id)}
        />
      )}
    </>
  );
}

/** For an optional field: "" means none (left out on create, null on save). */
export function optional(v: string | undefined, mode: "create" | "edit") {
  const t = (v ?? "").trim();
  if (t) return v;
  return mode === "create" ? undefined : null;
}
