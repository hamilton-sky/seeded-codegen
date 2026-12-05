import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { check } from "../../shared/check.ts";
import { commentBody } from "../../shared/comments.ts";
import { MOVE_LABELS, movesFor } from "../../shared/constants.ts";
import type { Move } from "../../shared/constants.ts";
import type { CommentRecord, WorkOrderRecord } from "../../shared/models.ts";
import { api, errorMessage } from "../lib/api.ts";
import { navigate } from "../lib/router.tsx";
import { invalidateWork, useComments, useLocations, useWorkOrder } from "../lib/queries.ts";
import { useSession } from "../lib/session.ts";
import { Alert } from "../components/ui/alert.tsx";
import { Badge, type BadgeTone } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { ConfirmDialog } from "../components/ui/dialog.tsx";
import { Field, Textarea } from "../components/ui/form.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { DetailList, Empty, PageFrame, TableWrap } from "../components/page.tsx";

const PRIORITY_TONE: Record<string, BadgeTone> = { urgent: "danger", normal: "neutral", low: "info" };

export function WorkOrderDetailPage({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const role = useSession((s) => s.role);
  const userId = useSession((s) => s.userId);
  const query = useWorkOrder(id);
  const locations = useLocations();
  const comments = useComments(id);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [commentText, setCommentText] = useState("");
  const [commentError, setCommentError] = useState<string | null>(null);

  const move = useMutation({
    mutationFn: (action: Move) => api.post<WorkOrderRecord>(`/work-orders/${id}/${action}`),
    onSuccess: async (row) => {
      setActionError(null);
      queryClient.setQueryData(["work-orders", id], row);
      await invalidateWork(queryClient);
    },
    onError: (err) => setActionError(errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: () => api.delete(`/work-orders/${id}`),
    onSuccess: async () => {
      setConfirmOpen(false);
      await invalidateWork(queryClient);
      navigate("/ui/work-orders");
    },
    onError: (err) => {
      setConfirmOpen(false);
      setActionError(errorMessage(err));
    },
  });

  const addComment = useMutation({
    mutationFn: (body: string) => api.post<CommentRecord>("/comments", { workOrderId: id, body }),
    onSuccess: async () => {
      setCommentText("");
      setCommentError(null);
      await queryClient.invalidateQueries({ queryKey: ["work-orders", id] });
    },
    onError: (err) => setCommentError(errorMessage(err)),
  });

  const removeComment = useMutation({
    mutationFn: (commentId: string) => api.delete(`/comments/${commentId}`),
    onSuccess: async () => {
      setCommentError(null);
      await queryClient.invalidateQueries({ queryKey: ["work-orders", id] });
    },
    onError: (err) => setCommentError(errorMessage(err)),
  });

  function submitComment(event: FormEvent) {
    event.preventDefault();
    const result = check(commentBody, commentText);
    if (!result.ok) {
      setCommentError(result.issues[0]?.message ?? "Comment is required");
      return;
    }
    setCommentError(null);
    addComment.mutate(result.data);
  }

  if (query.isPending) {
    return (
      <PageFrame title="Work order">
        <div aria-busy="true">
          <Skeleton className="h-40" />
        </div>
      </PageFrame>
    );
  }
  if (query.isError) {
    return (
      <PageFrame title="Work order">
        <Alert data-testid="work-orders-alert">{errorMessage(query.error)}</Alert>
      </PageFrame>
    );
  }

  const row = query.data;
  const locationName = locations.data?.find((l) => l.id === row.locationId)?.name ?? row.locationId;
  const closed = row.status === "done" || row.status === "cancelled";
  const message = actionError;

  return (
    <PageFrame
      title={`${row.number} · ${row.title}`}
      actions={
        <>
          <Button variant="outline" data-testid="work-orders-edit" onClick={() => navigate(`/ui/work-orders/${id}/edit`)}>
            Edit
          </Button>
          {role === "supervisor" ? (
            <Button variant="destructive" data-testid="work-orders-delete" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          ) : null}
        </>
      }
    >
      {message ? <Alert data-testid="work-orders-alert">{message}</Alert> : null}

      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={PRIORITY_TONE[row.priority]}>{row.priority}</Badge>
        <Badge tone={row.status === "done" ? "success" : row.status === "on-hold" ? "warning" : "info"}>
          {row.status}
        </Badge>
        {movesFor(row.status).map((action) => (
          <Button
            key={action}
            size="sm"
            variant={action === "cancel" ? "destructive" : "secondary"}
            data-testid={`work-orders-action-${action}`}
            disabled={move.isPending}
            onClick={() => move.mutate(action)}
          >
            {MOVE_LABELS[action]}
          </Button>
        ))}
      </div>

      <DetailList
        testId="work-orders-detail"
        rows={[
          ["Id", row.id],
          ["Number", row.number],
          ["Title", row.title],
          ["Details", row.details ?? ""],
          ["Location", locationName],
          ["Priority", row.priority],
          ["Photo", row.photo ? <img key={row.photo} src={`/files/${row.photo}`} alt="Photo" className="h-32 rounded-md border border-border" /> : ""],
          ["Status", row.status],
          ["Reported by", row.reportedBy],
          ["Assignee", row.assigneeId ?? ""],
          ["Created at", row.createdAt],
          ["Due by", row.dueBy],
          ["Closed at", row.closedAt ?? ""],
          ["Comment count", String(row.commentCount)],
        ]}
      />

      <ConfirmDialog
        open={confirmOpen}
        title="Delete this work order?"
        body="The work order and all its comments will be removed."
        confirmTestId="work-orders-confirm-delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onDismiss={() => setConfirmOpen(false)}
      />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Comments</h2>
        {comments.isPending ? (
          <div aria-busy="true">
            <Skeleton className="h-8" />
          </div>
        ) : null}
        {comments.isError ? <Alert data-testid="comments-alert">{errorMessage(comments.error)}</Alert> : null}
        {comments.isSuccess && comments.data.length === 0 ? (
          <Empty testId="comments-empty">No comments yet.</Empty>
        ) : null}
        {comments.isSuccess && comments.data.length > 0 ? (
          <TableWrap>
            <table data-testid="comments-table" className="w-full text-left text-sm">
              <thead className="bg-muted/60 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Body</th>
                  <th className="px-3 py-2 font-medium">Author</th>
                  <th className="px-3 py-2 font-medium">Created at</th>
                  <th className="px-3 py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {comments.data.map((c) => (
                  <tr key={c.id} data-testid={`comments-row-${c.id}`} className="border-t border-border">
                    <td className="px-3 py-2 whitespace-pre-line">{c.body}</td>
                    <td className="px-3 py-2">{c.authorId}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{c.createdAt}</td>
                    <td className="px-3 py-2">
                      {role === "supervisor" || c.authorId === userId ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          data-testid={`comments-delete-${c.id}`}
                          disabled={removeComment.isPending}
                          onClick={() => removeComment.mutate(c.id)}
                        >
                          Remove
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : null}

        {closed ? (
          <p className="text-xs text-muted-foreground">This work order is {row.status}, so it takes no more comments.</p>
        ) : (
          <form onSubmit={submitComment} noValidate className="space-y-2">
            <Field id="comments-field-body" label="Comment" error={undefined}>
              <Textarea
                id="comments-field-body"
                data-testid="comments-field-body"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
              />
            </Field>
            {commentError ? <Alert data-testid="comments-form-error">{commentError}</Alert> : null}
            <Button type="submit" data-testid="comments-submit" disabled={addComment.isPending}>
              Add comment
            </Button>
          </form>
        )}
      </section>
    </PageFrame>
  );
}
