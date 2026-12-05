import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { commentInput } from "../../shared/comments.ts";
import type { Move } from "../../shared/work-orders.ts";
import { api, errorMessage } from "../lib/api.ts";
import { queryClient } from "../lib/query.ts";
import { Link, navigate } from "../lib/router.tsx";
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Field,
  LinkButton,
  Loading,
  PageHeader,
  Panel,
  Table,
  Td,
  Textarea,
  Th,
} from "../components/ui.tsx";
import {
  MOVES_FROM,
  MOVE_LABEL,
  isClosed,
  type Comment,
  type Location,
  type WorkOrder,
} from "../lib/work-orders.ts";

export function WorkOrderDetail({ id }: { id: string }) {
  const [confirming, setConfirming] = useState(false);
  const order = useQuery({
    queryKey: ["work-orders", id],
    queryFn: () => api<WorkOrder>("GET", `/work-orders/${id}`),
  });
  const locations = useQuery({
    queryKey: ["locations"],
    queryFn: () => api<Location[]>("GET", "/locations"),
  });
  const comments = useQuery({
    queryKey: ["work-orders", id, "comments"],
    queryFn: () => api<Comment[]>("GET", `/work-orders/${id}/comments`),
    enabled: order.isSuccess,
  });

  const act = useMutation({
    mutationFn: (move: Move) => api<WorkOrder>("POST", `/work-orders/${id}/${move}`),
    onSuccess: async (row) => {
      queryClient.setQueryData(["work-orders", id], row);
      await queryClient.invalidateQueries({ queryKey: ["work-orders"] });
    },
  });
  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/work-orders/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["work-orders"] });
      navigate("/ui/work-orders");
    },
    onError: () => setConfirming(false),
  });

  if (order.isPending) return <Loading />;
  if (order.error) return <Alert data-testid="work-orders-alert">{errorMessage(order.error)}</Alert>;
  const row = order.data;
  const locationName = locations.data?.find((l) => l.id === row.locationId)?.name ?? row.locationId;
  const error = act.error ?? remove.error;

  return (
    <>
      <PageHeader title={`${row.number} · ${row.title}`} />
      {error ? <Alert data-testid="work-orders-alert">{errorMessage(error)}</Alert> : null}

      <Panel className="mb-3">
        <dl data-testid="work-orders-detail" className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2">
          <dt className="text-muted">Id</dt>
          <dd>{row.id}</dd>
          <dt className="text-muted">Number</dt>
          <dd>{row.number}</dd>
          <dt className="text-muted">Location</dt>
          <dd>
            <Link to={`/ui/locations/${row.locationId}`} className="text-primary hover:underline">
              {locationName}
            </Link>
          </dd>
          <dt className="text-muted">Title</dt>
          <dd>{row.title}</dd>
          <dt className="text-muted">Details</dt>
          <dd className="whitespace-pre-wrap">{row.details}</dd>
          <dt className="text-muted">Priority</dt>
          <dd>
            <Badge value={row.priority} />
          </dd>
          <dt className="text-muted">Photo</dt>
          <dd>
            {row.photo ? (
              <a href={`/files/${row.photo}`} target="_blank" rel="noreferrer">
                <img src={`/files/${row.photo}`} alt="Work order photo" className="h-24 rounded border border-border object-cover" />
              </a>
            ) : null}
          </dd>
          <dt className="text-muted">Status</dt>
          <dd>{row.status}</dd>
          <dt className="text-muted">Reported by</dt>
          <dd>{row.reportedBy}</dd>
          <dt className="text-muted">Assignee</dt>
          <dd>{row.assigneeId}</dd>
          <dt className="text-muted">Created at</dt>
          <dd>{row.createdAt}</dd>
          <dt className="text-muted">Due by</dt>
          <dd>{row.dueBy}</dd>
          <dt className="text-muted">Closed at</dt>
          <dd>{row.closedAt}</dd>
          <dt className="text-muted">Comment count</dt>
          <dd>{row.commentCount}</dd>
        </dl>
      </Panel>

      <div className="mb-4 flex flex-wrap gap-2">
        {MOVES_FROM[row.status].map((move) => (
          <Button
            key={move}
            variant={move === "cancel" ? "outline" : "default"}
            data-testid={`work-orders-action-${move}`}
            disabled={act.isPending}
            onClick={() => act.mutate(move)}
          >
            {MOVE_LABEL[move]}
          </Button>
        ))}
        <LinkButton to={`/ui/work-orders/${id}/edit`} variant="outline" data-testid="work-orders-edit">
          Edit
        </LinkButton>
        <Button variant="destructive" data-testid="work-orders-delete" onClick={() => setConfirming(true)}>
          Delete
        </Button>
      </div>

      <section className="grid gap-2">
        <h2 className="text-sm font-semibold">Comments</h2>
        <CommentsSection workOrderId={id} closed={isClosed(row.status)} loading={comments.isPending} error={comments.error} items={comments.data} />
      </section>

      <ConfirmDialog
        open={confirming}
        title="Delete this work order?"
        message="Its comments go with it. This cannot be undone."
        confirmLabel="Delete"
        confirmTestId="work-orders-confirm-delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

function CommentsSection({
  workOrderId,
  closed,
  loading,
  error,
  items,
}: {
  workOrderId: string;
  closed: boolean;
  loading: boolean;
  error: Error | null;
  items: Comment[] | undefined;
}) {
  const [body, setBody] = useState("");
  const [bodyError, setBodyError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["work-orders", workOrderId, "comments"] }),
      queryClient.invalidateQueries({ queryKey: ["work-orders", workOrderId] }),
    ]);

  const add = useMutation({
    mutationFn: (text: string) => api<Comment>("POST", "/comments", { workOrderId, body: text }),
    onSuccess: async () => {
      setBody("");
      await refresh();
    },
    onError: (e) => setFormError(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (commentId: string) => api<void>("DELETE", `/comments/${commentId}`),
    onSuccess: refresh,
    onError: (e) => setFormError(errorMessage(e)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const parsed = commentInput.safeParse({ workOrderId, body });
    if (!parsed.success) {
      setBodyError(parsed.error.issues[0]?.message);
      return;
    }
    setBodyError(undefined);
    add.mutate(parsed.data.body);
  }

  return (
    <>
      {error ? <Alert data-testid="comments-alert">{errorMessage(error)}</Alert> : null}
      {formError ? <Alert data-testid="comments-alert">{formError}</Alert> : null}
      {loading ? (
        <Loading />
      ) : error ? null : !items || items.length === 0 ? (
        <p data-testid="comments-empty" className="text-muted">
          No comments yet.
        </p>
      ) : (
        <Table testId="comments-table">
          <thead>
            <tr>
              <Th>Body</Th>
              <Th>Author</Th>
              <Th>Created at</Th>
              <Th>Actions</Th>
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.id} data-testid={`comments-row-${c.id}`}>
                <Td className="whitespace-pre-wrap">{c.body}</Td>
                <Td>{c.authorId}</Td>
                <Td>{c.createdAt}</Td>
                <Td>
                  <Button size="sm" variant="ghost" data-testid={`comments-delete-${c.id}`} onClick={() => remove.mutate(c.id)}>
                    Delete
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {closed ? (
        <p className="text-xs text-muted">This work order is closed, so it takes no new comments.</p>
      ) : (
        <form onSubmit={submit} noValidate className="grid max-w-xl gap-2">
          <Field id="comments-field-body" label="Body" error={bodyError}>
            <Textarea
              id="comments-field-body"
              data-testid="comments-field-body"
              value={body}
              aria-invalid={bodyError ? "true" : undefined}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          <div>
            <Button type="submit" data-testid="comments-submit" disabled={add.isPending}>
              Comment
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
