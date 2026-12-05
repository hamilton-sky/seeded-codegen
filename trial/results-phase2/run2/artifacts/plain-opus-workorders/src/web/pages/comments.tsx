import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api, errorMessage } from "../lib/api.ts";
import { check, keys, useComment, useComments, useWorkOrders } from "../lib/queries.ts";
import { Link, navigate, ui } from "../lib/router.tsx";
import { Alert, Button, Card, ConfirmDialog, DataTable, DetailList, Field, Page, PageHeader, Row, Select, Skeleton, Td, Textarea } from "../components/ui.tsx";
import { commentCreateSchema, type Comment } from "../../shared/comments.ts";

const P = "comments";

function useWorkOrderTitles() {
  const q = useWorkOrders("limit=1000");
  const map = useMemo(() => new Map((q.data?.items ?? []).map((w) => [w.id, w.title])), [q.data]);
  return { map, items: q.data?.items ?? [] };
}

export function CommentsList() {
  const q = useComments();
  const { map } = useWorkOrderTitles();
  return (
    <Page>
      <PageHeader title="Comments">
        <Button data-testid={`${P}-new`} onClick={() => navigate(ui(`/${P}/new`))}>
          New
        </Button>
      </PageHeader>
      {q.isPending ? (
        <Skeleton />
      ) : q.isError ? (
        <Alert testId={`${P}-alert`}>{errorMessage(q.error)}</Alert>
      ) : q.data.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          <div data-testid={`${P}-empty`}>No comments yet.</div>
        </Card>
      ) : (
        <DataTable testId={`${P}-table`} headers={["Work order", "Body", "Author id", "Created at"]}>
          {q.data.map((c, i) => (
            <Row key={c.id} testId={`${P}-row-${c.id}`} index={i}>
              <Td>
                <Link href={ui(`/${P}/${c.id}`)} className="font-medium text-primary hover:underline">
                  {map.get(c.workOrderId) ?? c.workOrderId}
                </Link>
              </Td>
              <Td className="max-w-md whitespace-pre-wrap">{c.body}</Td>
              <Td>{c.authorId}</Td>
              <Td className="whitespace-nowrap font-mono text-xs">{c.createdAt}</Td>
            </Row>
          ))}
        </DataTable>
      )}
    </Page>
  );
}

export function CommentDetail({ id }: { id: string }) {
  const q = useComment(id);
  const { map } = useWorkOrderTitles();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/${P}/${encodeURIComponent(id)}`),
    onSuccess: () => {
      qc.removeQueries({ queryKey: keys.comment(id) });
      qc.invalidateQueries({ queryKey: keys.comments });
      qc.invalidateQueries({ queryKey: keys.workOrders });
      navigate(ui(`/${P}`));
    },
    onError: (e) => {
      setConfirm(false);
      setError(errorMessage(e));
    },
  });
  return (
    <Page>
      <PageHeader title="Comment">
        {q.data ? (
          <Button variant="destructive" data-testid={`${P}-delete`} onClick={() => setConfirm(true)}>
            Delete
          </Button>
        ) : null}
      </PageHeader>
      {error ? (
        <div className="mb-3">
          <Alert testId={`${P}-alert`}>{error}</Alert>
        </div>
      ) : null}
      {q.isPending ? (
        <Skeleton rows={4} />
      ) : q.isError ? (
        <Alert testId={`${P}-alert`}>{errorMessage(q.error)}</Alert>
      ) : (
        <Card className="max-w-2xl p-4">
          <DetailList
            testId={`${P}-detail`}
            items={[
              ["Id", q.data.id],
              [
                "Work order",
                <Link href={ui(`/work-orders/${q.data.workOrderId}`)} className="text-primary hover:underline">
                  {map.get(q.data.workOrderId) ?? q.data.workOrderId}
                </Link>,
              ],
              ["Body", <span className="whitespace-pre-wrap">{q.data.body}</span>],
              ["Author id", q.data.authorId],
              ["Created at", q.data.createdAt],
            ]}
          />
        </Card>
      )}
      <ConfirmDialog
        open={confirm}
        title="Take this comment back?"
        message="The comment is deleted for good."
        confirmTestId={`${P}-confirm-delete`}
        busy={del.isPending}
        onConfirm={() => del.mutate()}
        onClose={() => setConfirm(false)}
      />
    </Page>
  );
}

type Draft = { workOrderId: string; body: string };
const useDraft = create<{
  values: Draft;
  errors: Record<string, string>;
  formError: string | null;
  reset: (v: Draft) => void;
  set: (k: keyof Draft, v: string) => void;
  setErrors: (e: Record<string, string>, formError?: string | null) => void;
}>((set) => ({
  values: { workOrderId: "", body: "" },
  errors: {},
  formError: null,
  reset: (values) => set({ values, errors: {}, formError: null }),
  set: (k, v) => set((s) => ({ values: { ...s.values, [k]: v }, errors: { ...s.errors, [k]: "" } })),
  setErrors: (errors, formError = null) => set({ errors, formError }),
}));

export function CommentForm({ defaultWorkOrderId }: { defaultWorkOrderId: string }) {
  const { items } = useWorkOrderTitles();
  const qc = useQueryClient();
  const { values, errors, formError, reset, set, setErrors } = useDraft();
  useEffect(() => {
    reset({ workOrderId: defaultWorkOrderId, body: "" });
  }, [defaultWorkOrderId, reset]);

  const save = useMutation({
    mutationFn: (body: Draft) => api<Comment>("POST", `/${P}`, body),
    onSuccess: (c) => {
      qc.setQueryData(keys.comment(c.id), c);
      qc.invalidateQueries({ queryKey: keys.comments });
      qc.invalidateQueries({ queryKey: keys.workOrders });
      navigate(ui(`/${P}/${c.id}`));
    },
    onError: (e) => setErrors({}, errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = check(commentCreateSchema, values);
    if (Object.keys(r.errors).length || !r.data) {
      setErrors(r.errors);
      return;
    }
    setErrors({});
    save.mutate(r.data);
  };

  return (
    <Page>
      <PageHeader title="New comment" />
      <Card className="max-w-lg p-4">
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          {formError ? <Alert testId={`${P}-form-error`}>{formError}</Alert> : null}
          <Field id={`${P}-field-workOrderId`} label="Work order" error={errors.workOrderId}>
            <Select
              id={`${P}-field-workOrderId`}
              data-testid={`${P}-field-workOrderId`}
              value={values.workOrderId}
              aria-invalid={errors.workOrderId ? true : undefined}
              onChange={(e) => set("workOrderId", e.target.value)}
            >
              <option value=""></option>
              {items.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`${P}-field-body`} label="Body" error={errors.body}>
            <Textarea
              id={`${P}-field-body`}
              data-testid={`${P}-field-body`}
              value={values.body}
              aria-invalid={errors.body ? true : undefined}
              onChange={(e) => set("body", e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => navigate(ui(`/${P}`))}>
              Back
            </Button>
            <Button type="submit" data-testid={`${P}-submit`} disabled={save.isPending}>
              Create
            </Button>
          </div>
        </form>
      </Card>
    </Page>
  );
}
