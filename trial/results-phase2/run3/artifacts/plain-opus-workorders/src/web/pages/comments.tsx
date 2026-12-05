import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import { motion } from "motion/react";
import { api, labelOf, queryClient } from "../lib/api.ts";
import { Link, navigate } from "../lib/router.tsx";
import { useSession } from "../lib/session.ts";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DetailList,
  EmptyState,
  Field,
  LoadingBlock,
  PageHeader,
  Select,
  TableShell,
  Textarea,
  Time,
} from "../components/ui.tsx";
import { commentCreateSchema, type Comment } from "../../shared/comments.ts";
import { isClosed, type WorkOrder, type WorkOrderPage } from "../../shared/workOrders.ts";
import { fieldErrors } from "../../shared/errors.ts";

function useAllWorkOrders() {
  return useQuery({
    queryKey: ["work-orders", "all"],
    queryFn: () => api<WorkOrderPage>("GET", "/work-orders?limit=1000"),
  });
}

function afterCommentChange(workOrderId?: string) {
  void queryClient.invalidateQueries({ queryKey: ["comments"] });
  if (workOrderId) void queryClient.invalidateQueries({ queryKey: ["work-orders"] });
}

export function CommentsList() {
  const q = useQuery({ queryKey: ["comments", "list"], queryFn: () => api<Comment[]>("GET", "/comments") });
  const wos = useAllWorkOrders();
  const titles = new Map((wos.data?.items ?? []).map((w) => [w.id, w.title] as const));
  return (
    <div>
      <PageHeader
        title="Comments"
        subtitle="Notes left on work orders"
        actions={
          <Button data-testid="comments-new" onClick={() => navigate("/ui/comments/new")}>
            New
          </Button>
        }
      />
      {q.isPending || wos.isPending ? (
        <LoadingBlock />
      ) : q.isError ? (
        <Alert data-testid="comments-alert">{q.error.message}</Alert>
      ) : q.data.length === 0 ? (
        <EmptyState data-testid="comments-empty" title="No comments yet" />
      ) : (
        <TableShell data-testid="comments-table">
          <thead>
            <tr>
              <th>{labelOf("body")}</th>
              <th>Work order</th>
              <th>{labelOf("authorId")}</th>
              <th>{labelOf("createdAt")}</th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((c, i) => (
              <motion.tr
                key={c.id}
                data-testid={`comments-row-${c.id}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i * 0.015, 0.3) }}
              >
                <td className="max-w-md truncate">
                  <Link href={`/ui/comments/${c.id}`} className="text-primary hover:underline">
                    {c.body}
                  </Link>
                </td>
                <td>
                  <Link href={`/ui/work-orders/${c.workOrderId}`} className="hover:underline">
                    {titles.get(c.workOrderId) ?? c.workOrderId}
                  </Link>
                </td>
                <td>{c.authorId}</td>
                <td className="whitespace-nowrap">
                  <Time iso={c.createdAt} />
                </td>
              </motion.tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </div>
  );
}

type Draft = { workOrderId: string; body: string };
const useCommentDraft = create<{ draft: Draft; set: (d: Partial<Draft>) => void; reset: () => void }>()((set) => ({
  draft: { workOrderId: "", body: "" },
  set: (d) => set((s) => ({ draft: { ...s.draft, ...d } })),
  reset: () => set({ draft: { workOrderId: "", body: "" } }),
}));

export function CommentForm() {
  const { draft, set, reset } = useCommentDraft();
  const wos = useAllWorkOrders();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: unknown) => api<Comment>("POST", "/comments", body),
    onSuccess: (c) => {
      queryClient.setQueryData(["comments", "detail", c.id], c);
      afterCommentChange(c.workOrderId);
      reset();
      navigate(`/ui/comments/${c.id}`);
    },
    onError: (e) => setFormError(e.message),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const r = commentCreateSchema.safeParse(draft);
    if (!r.success) {
      setErrors(fieldErrors(r.error));
      return;
    }
    setErrors({});
    save.mutate(r.data);
  };
  return (
    <div className="mx-auto max-w-lg">
      <PageHeader title="New comment" />
      <Card className="p-4">
        <form onSubmit={submit} noValidate className="grid gap-4">
          {formError ? <Alert data-testid="comments-form-error">{formError}</Alert> : null}
          <Field id="comments-field-workOrderId" label="Work order" error={errors.workOrderId}>
            <Select
              id="comments-field-workOrderId"
              data-testid="comments-field-workOrderId"
              value={draft.workOrderId}
              aria-invalid={errors.workOrderId ? true : undefined}
              onChange={(e) => set({ workOrderId: e.target.value })}
            >
              <option value=""></option>
              {(wos.data?.items ?? []).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="comments-field-body" label={labelOf("body")} error={errors.body}>
            <Textarea
              id="comments-field-body"
              data-testid="comments-field-body"
              value={draft.body}
              aria-invalid={errors.body ? true : undefined}
              onChange={(e) => set({ body: e.target.value })}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => window.history.back()}>
              Back
            </Button>
            <Button type="submit" data-testid="comments-submit" disabled={save.isPending}>
              Create
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export function CommentDetail({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["comments", "detail", id], queryFn: () => api<Comment>("GET", `/comments/${id}`) });
  const wos = useAllWorkOrders();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/comments/${id}`),
    onSuccess: () => {
      setConfirm(false);
      queryClient.removeQueries({ queryKey: ["comments", "detail", id] });
      afterCommentChange(q.data?.workOrderId);
      navigate("/ui/comments");
    },
    onError: (e) => {
      setConfirm(false);
      setError(e.message);
    },
  });
  if (q.isPending) return <LoadingBlock rows={4} />;
  if (q.isError) return <Alert data-testid="comments-alert">{q.error.message}</Alert>;
  const c = q.data;
  const title = wos.data?.items.find((w) => w.id === c.workOrderId)?.title ?? c.workOrderId;
  return (
    <div className="grid gap-4">
      <PageHeader
        title="Comment"
        subtitle={<Link href="/ui/comments" className="hover:underline">← All comments</Link>}
        actions={
          <Button variant="destructive" data-testid="comments-delete" onClick={() => setConfirm(true)}>
            Delete
          </Button>
        }
      />
      {error ? <Alert data-testid="comments-alert">{error}</Alert> : null}
      <DetailList
        data-testid="comments-detail"
        items={[
          ["Id", <span className="font-mono text-[11px]">{c.id}</span>],
          ["Work order", <Link href={`/ui/work-orders/${c.workOrderId}`} className="text-primary hover:underline">{title}</Link>],
          [labelOf("body"), <span className="whitespace-pre-wrap">{c.body}</span>],
          [labelOf("authorId"), c.authorId],
          [labelOf("createdAt"), <Time iso={c.createdAt} />],
        ]}
      />
      <ConfirmDialog
        open={confirm}
        title="Take back this comment?"
        description="The comment will be deleted."
        confirmTestId="comments-confirm-delete"
        pending={del.isPending}
        onConfirm={() => del.mutate()}
        onClose={() => setConfirm(false)}
      />
    </div>
  );
}

/** The comments of one work order, on its detail page. */
export function CommentsPanel({ workOrder }: { workOrder: WorkOrder }) {
  const q = useQuery({
    queryKey: ["comments", "wo", workOrder.id],
    queryFn: () => api<Comment[]>("GET", `/work-orders/${workOrder.id}/comments`),
  });
  const { userId, role } = useSession();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: (b: string) => api<Comment>("POST", "/comments", { workOrderId: workOrder.id, body: b }),
    onSuccess: () => {
      setBody("");
      setError(null);
      afterCommentChange(workOrder.id);
    },
    onError: (e) => setError(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api<void>("DELETE", `/comments/${id}`),
    onSuccess: () => afterCommentChange(workOrder.id),
    onError: (e) => setError(e.message),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = commentCreateSchema.safeParse({ workOrderId: workOrder.id, body });
    if (!r.success) {
      setError(fieldErrors(r.error).body ?? "Invalid comment");
      return;
    }
    add.mutate(r.data.body);
  };
  const closed = isClosed(workOrder.status);

  return (
    <section className="grid gap-2">
      <h2 className="text-sm font-semibold">Comments</h2>
      {error ? <Alert data-testid="comments-alert">{error}</Alert> : null}
      {q.isPending ? (
        <LoadingBlock rows={2} />
      ) : q.isError ? (
        <Alert data-testid="comments-alert">{q.error.message}</Alert>
      ) : q.data.length === 0 ? (
        <p data-testid="comments-empty" className="text-xs text-muted-foreground">No comments yet.</p>
      ) : (
        <TableShell data-testid="comments-table">
          <thead>
            <tr>
              <th>{labelOf("body")}</th>
              <th>{labelOf("authorId")}</th>
              <th>{labelOf("createdAt")}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((c) => (
              <motion.tr key={c.id} data-testid={`comments-row-${c.id}`} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
                <td className="whitespace-pre-wrap">
                  <Link href={`/ui/comments/${c.id}`} className="hover:underline">
                    {c.body}
                  </Link>
                </td>
                <td>{c.authorId}</td>
                <td className="whitespace-nowrap">
                  <Time iso={c.createdAt} />
                </td>
                <td className="text-right">
                  {userId && (userId === c.authorId || role === "supervisor") ? (
                    <Button variant="ghost" size="xs" disabled={remove.isPending} onClick={() => remove.mutate(c.id)}>
                      Remove
                    </Button>
                  ) : null}
                </td>
              </motion.tr>
            ))}
          </tbody>
        </TableShell>
      )}
      {closed ? (
        <p className="text-xs text-muted-foreground">This work order is {workOrder.status}; comments are closed.</p>
      ) : (
        <form onSubmit={submit} className="grid gap-2">
          <label htmlFor="work-order-comment" className="sr-only">
            Add a comment
          </label>
          <Textarea
            id="work-order-comment"
            placeholder="Add a comment…"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="min-h-16"
          />
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={add.isPending}>
              Comment
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
