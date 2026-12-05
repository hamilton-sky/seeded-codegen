import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../lib/api.ts";
import { Link, navigate, useLocation } from "../lib/router.tsx";
import { createDraftStore, keys, useAllWorkOrders, useComment, useComments } from "../lib/queries.ts";
import { zodErrors, type FieldErrors } from "../lib/utils.ts";
import { Alert, Button, Card, ConfirmDialog, DataTable, DescriptionList, Field, LinkButton, Loading, Mono, PageHeader, Row, Select, Td, Textarea } from "../components/ui.tsx";
import { commentCreateSchema, type Comment } from "../../shared/comments.ts";

function useWorkOrderNumbers() {
  const q = useAllWorkOrders();
  return { numbers: useMemo(() => new Map((q.data?.items ?? []).map((w) => [w.id, w.number])), [q.data]), list: q.data?.items ?? [] };
}

export function CommentsList() {
  const q = useComments();
  const { numbers } = useWorkOrderNumbers();
  return (
    <>
      <PageHeader
        title="Comments"
        subtitle="Notes left on work orders"
        actions={
          <LinkButton to="/comments/new" data-testid="comments-new">
            New
          </LinkButton>
        }
      />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <Alert testId="comments-alert">{errorMessage(q.error)}</Alert>
      ) : q.data.length === 0 ? (
        <Card data-testid="comments-empty" className="p-8 text-center text-muted-foreground">
          No comments yet.
        </Card>
      ) : (
        <DataTable testId="comments-table" headers={["Body", "Work order", "Author id", "Created at"]}>
          {q.data.map((c, i) => (
            <Row key={c.id} testId={`comments-row-${c.id}`} index={i}>
              <Td>
                <Link to={`/comments/${c.id}`} className="text-primary hover:underline">
                  {c.body}
                </Link>
              </Td>
              <Td>
                <Link to={`/work-orders/${c.workOrderId}`} className="font-mono text-xs hover:underline">
                  {numbers.get(c.workOrderId) ?? c.workOrderId}
                </Link>
              </Td>
              <Td>{c.authorId}</Td>
              <Td className="whitespace-nowrap">
                <Mono>{c.createdAt}</Mono>
              </Td>
            </Row>
          ))}
        </DataTable>
      )}
    </>
  );
}

export function CommentDetail({ id }: { id: string }) {
  const q = useComment(id);
  const { numbers } = useWorkOrderNumbers();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/comments/${encodeURIComponent(id)}`),
    onSuccess: () => {
      qc.removeQueries({ queryKey: keys.comment(id) });
      qc.invalidateQueries({ queryKey: keys.comments });
      qc.invalidateQueries({ queryKey: keys.workOrders });
      navigate("/comments");
    },
    onSettled: () => setConfirm(false),
  });
  if (q.isPending) return <Loading rows={4} />;
  if (q.isError) return <Alert testId="comments-alert">{errorMessage(q.error)}</Alert>;
  const c = q.data;
  return (
    <>
      <PageHeader
        title="Comment"
        subtitle={<Link to="/comments" className="hover:underline">← Comments</Link>}
        actions={
          <Button variant="destructive" data-testid="comments-delete" onClick={() => setConfirm(true)}>
            Delete
          </Button>
        }
      />
      {del.isError ? (
        <div className="mb-3">
          <Alert testId="comments-alert">{errorMessage(del.error)}</Alert>
        </div>
      ) : null}
      <Card className="p-4">
        <DescriptionList
          testId="comments-detail"
          items={[
            ["Id", <span className="font-mono text-xs">{c.id}</span>],
            [
              "Work order",
              <Link to={`/work-orders/${c.workOrderId}`} className="text-primary hover:underline">
                {numbers.get(c.workOrderId) ?? c.workOrderId}
              </Link>,
            ],
            ["Body", <span className="whitespace-pre-wrap">{c.body}</span>],
            ["Author id", c.authorId],
            ["Created at", <Mono>{c.createdAt}</Mono>],
          ]}
        />
      </Card>
      <ConfirmDialog
        open={confirm}
        busy={del.isPending}
        testId="comments-confirm-delete"
        title="Take back this comment?"
        body="The comment will be deleted."
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate()}
      />
    </>
  );
}

type Draft = { workOrderId: string; body: string };
const useDrafts = createDraftStore<Draft>();
const EMPTY: Draft = { workOrderId: "", body: "" };

export function CommentForm() {
  const { search } = useLocation();
  const { list } = useWorkOrderNumbers();
  const draft = useDrafts((s) => s.drafts.new) ?? EMPTY;
  const put = useDrafts((s) => s.put);
  const clear = useDrafts((s) => s.clear);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const qc = useQueryClient();
  const preset = search.get("workOrderId");

  useEffect(() => {
    if (preset) put("new", { ...(useDrafts.getState().drafts.new ?? EMPTY), workOrderId: preset });
  }, [preset, put]);

  const save = useMutation({
    mutationFn: (body: unknown) => api<Comment>("POST", "/comments", body),
    onSuccess: (c) => {
      qc.setQueryData(keys.comment(c.id), c);
      qc.invalidateQueries({ queryKey: keys.comments });
      qc.invalidateQueries({ queryKey: keys.workOrders });
      clear("new");
      navigate(`/comments/${c.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const set = (patch: Partial<Draft>) => put("new", { ...(useDrafts.getState().drafts.new ?? EMPTY), ...patch });

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = commentCreateSchema.safeParse(draft);
    if (!parsed.success) return setErrors(zodErrors(parsed.error));
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <>
      <PageHeader title="New comment" subtitle={<Link to="/comments" className="hover:underline">← Comments</Link>} />
      <Card className="max-w-2xl p-4">
        <form noValidate onSubmit={submit} className="grid gap-3">
          {formError ? <Alert testId="comments-form-error">{formError}</Alert> : null}
          <Field id="comments-field-workOrderId" label="Work order" error={errors.workOrderId}>
            <Select
              id="comments-field-workOrderId"
              data-testid="comments-field-workOrderId"
              value={draft.workOrderId}
              onChange={(e) => set({ workOrderId: e.target.value })}
              aria-invalid={errors.workOrderId ? true : undefined}
            >
              <option value=""></option>
              {list.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.number}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="comments-field-body" label="Body" error={errors.body} hint={`${draft.body.length} / 2000`}>
            <Textarea id="comments-field-body" data-testid="comments-field-body" value={draft.body} onChange={(e) => set({ body: e.target.value })} aria-invalid={errors.body ? true : undefined} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" data-testid="comments-submit" disabled={save.isPending}>
              Create
            </Button>
            <LinkButton variant="ghost" to="/comments">
              Cancel
            </LinkButton>
          </div>
        </form>
      </Card>
    </>
  );
}
