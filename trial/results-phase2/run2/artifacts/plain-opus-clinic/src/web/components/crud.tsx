import { useState, type ReactNode } from "react";
import type { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { api, errorMessage } from "../lib/api.ts";
import { Link, navigate } from "../lib/router.tsx";
import { ConfirmDialog, DataTable, DetailList, EmptyState, ErrorAlert, FetchBar, Loading, Page, type Column } from "./ui.tsx";
import { ResourceForm, type DraftStore, type FieldDef, type Values } from "./form.tsx";

export interface Resource<T extends { id: string }> {
  path: string;
  singular: string;
  plural: string;
  /** The row's display value. */
  title: (row: T) => string;
  /** Fields of the form; may depend on loaded options. */
  useFields: () => FieldDef[];
  createSchema: z.ZodType;
  updateSchema: z.ZodType;
  toValues: (row: T) => Values;
  detail: (row: T) => [string, ReactNode][];
  columns: Column<T>[];
  canDelete: boolean;
  drafts: DraftStore;
  emptyText: string;
}

export function useRows<T>(path: string) {
  return useQuery({ queryKey: [path, "list"], queryFn: () => api<T[]>("GET", `/${path}`) });
}

export function useRow<T>(path: string, id: string) {
  return useQuery({ queryKey: [path, "one", id], queryFn: () => api<T>("GET", `/${path}/${encodeURIComponent(id)}`) });
}

export function NewButton({ path }: { path: string }) {
  return (
    <Button variant="contained" component={Link} to={`/${path}/new`} data-testid={`${path}-new`}>
      New
    </Button>
  );
}

export function SimpleListPage<T extends { id: string }>({ r }: { r: Resource<T> }) {
  const q = useRows<T>(r.path);
  return (
    <Page title={r.plural} actions={<NewButton path={r.path} />}>
      {q.isSuccess ? <FetchBar active={q.isFetching} /> : null}
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorAlert testId={`${r.path}-alert`} message={errorMessage(q.error)} />
      ) : q.data.length === 0 ? (
        <EmptyState testId={`${r.path}-empty`}>
          <Typography sx={{ mb: 2 }}>{r.emptyText}</Typography>
          <Button variant="outlined" component={Link} to={`/${r.path}/new`}>
            Add the first one
          </Button>
        </EmptyState>
      ) : (
        <DataTable path={r.path} columns={r.columns} rows={q.data} detailPath={(row) => `/${r.path}/${row.id}`} />
      )}
    </Page>
  );
}

export function DetailPage<T extends { id: string }>({
  r,
  id,
  actions,
  actionError,
  children,
}: {
  r: Resource<T>;
  id: string;
  actions?: (row: T) => ReactNode;
  actionError?: string | null;
  children?: (row: T) => ReactNode;
}) {
  const qc = useQueryClient();
  const q = useRow<T>(r.path, id);
  const [confirm, setConfirm] = useState(false);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/${r.path}/${encodeURIComponent(id)}`),
    onSuccess: () => {
      setConfirm(false);
      qc.setQueriesData<T[]>({ queryKey: [r.path, "list"] }, (old) => old?.filter((x) => x.id !== id));
      qc.removeQueries({ queryKey: [r.path, "one", id] });
      void qc.invalidateQueries({ queryKey: [r.path, "list"] });
      navigate(`/${r.path}`);
    },
    onError: () => setConfirm(false),
  });

  const error = del.error ? errorMessage(del.error) : actionError ?? null;
  return (
    <Page
      title={q.data ? r.title(q.data) : r.singular}
      actions={
        q.data ? (
          <>
            {actions?.(q.data)}
            <Button variant="outlined" component={Link} to={`/${r.path}/${id}/edit`} data-testid={`${r.path}-edit`}>
              Edit
            </Button>
            {r.canDelete ? (
              <Button variant="outlined" color="error" data-testid={`${r.path}-delete`} onClick={() => setConfirm(true)}>
                Delete
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      {q.isPending ? (
        <Loading rows={5} />
      ) : q.isError ? (
        <ErrorAlert testId={`${r.path}-alert`} message={errorMessage(q.error)} />
      ) : (
        <>
          {error ? <ErrorAlert testId={`${r.path}-alert`} message={error} /> : null}
          <DetailList testId={`${r.path}-detail`} items={[["Id", q.data.id], ...r.detail(q.data)]} />
          {children?.(q.data)}
          <Button component={Link} to={`/${r.path}`}>
            ← All {r.plural.toLowerCase()}
          </Button>
          <ConfirmDialog
            open={confirm}
            title={`Delete this ${r.singular.toLowerCase()}?`}
            message={`${r.title(q.data)} will be removed for good.`}
            confirmTestId={`${r.path}-confirm-delete`}
            busy={del.isPending}
            onConfirm={() => del.mutate()}
            onClose={() => setConfirm(false)}
          />
        </>
      )}
    </Page>
  );
}

export function NewPage<T extends { id: string }>({ r }: { r: Resource<T> }) {
  const qc = useQueryClient();
  const fields = r.useFields();
  const key = "new";
  const draft = r.drafts((s) => s.drafts[key]);
  const setDraft = r.drafts((s) => s.setDraft);
  const clearDraft = r.drafts((s) => s.clearDraft);
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<T>("POST", `/${r.path}`, body),
    onSuccess: (row) => {
      clearDraft(key);
      qc.setQueryData([r.path, "one", row.id], row);
      void qc.invalidateQueries({ queryKey: [r.path, "list"] });
      navigate(`/${r.path}/${row.id}`);
    },
  });
  return (
    <Page title={`New ${r.singular.toLowerCase()}`}>
      <ResourceForm
        path={r.path}
        mode="create"
        fields={fields}
        schema={r.createSchema}
        values={draft ?? {}}
        onChange={(v) => setDraft(key, v)}
        onSubmit={(body) => create.mutate(body)}
        pending={create.isPending}
        serverError={create.error ? errorMessage(create.error) : null}
        onCancel={() => navigate(`/${r.path}`)}
      />
    </Page>
  );
}

export function EditPage<T extends { id: string }>({ r, id }: { r: Resource<T>; id: string }) {
  const qc = useQueryClient();
  const fields = r.useFields();
  const q = useRow<T>(r.path, id);
  const key = `edit:${id}`;
  const draft = r.drafts((s) => s.drafts[key]);
  const setDraft = r.drafts((s) => s.setDraft);
  const clearDraft = r.drafts((s) => s.clearDraft);
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<T>("PATCH", `/${r.path}/${encodeURIComponent(id)}`, body),
    onSuccess: (row) => {
      clearDraft(key);
      qc.setQueryData([r.path, "one", row.id], row);
      void qc.invalidateQueries({ queryKey: [r.path, "list"] });
      navigate(`/${r.path}/${row.id}`);
    },
  });
  return (
    <Page title={q.data ? `Edit ${r.title(q.data)}` : `Edit ${r.singular.toLowerCase()}`}>
      {q.isPending ? (
        <Loading rows={4} />
      ) : q.isError ? (
        <ErrorAlert testId={`${r.path}-alert`} message={errorMessage(q.error)} />
      ) : (
        <ResourceForm
          path={r.path}
          mode="edit"
          fields={fields}
          schema={r.updateSchema}
          values={draft ?? r.toValues(q.data)}
          onChange={(v) => setDraft(key, v)}
          onSubmit={(body) => save.mutate(body)}
          pending={save.isPending}
          serverError={save.error ? errorMessage(save.error) : null}
          onCancel={() => {
            clearDraft(key);
            navigate(`/${r.path}/${id}`);
          }}
        />
      )}
    </Page>
  );
}
