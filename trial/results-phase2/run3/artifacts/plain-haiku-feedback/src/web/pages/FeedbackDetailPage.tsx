import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { Alert, Button, Dialog, PageHeader, Select, Skeleton, buttonVariants } from "../components/ui";
import { api } from "../lib/api";
import { Link, navigate, uiPath } from "../lib/router";
import { type Feedback, type Topic } from "../lib/types";
import { useFeedbackDetailStore } from "../stores";

type Method = "POST" | "PUT" | "DELETE";

const MOVE_LABELS: Record<string, { action: string; label: string }> = {
  new: { action: "triage", label: "Triage" },
  triaged: { action: "close", label: "Close" },
  closed: { action: "reopen", label: "Reopen" },
};

export function FeedbackDetailPage({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const topicToAdd = useFeedbackDetailStore((state) => state.topicToAdd);
  const setTopicToAdd = useFeedbackDetailStore((state) => state.setTopicToAdd);
  const deleteOpen = useFeedbackDetailStore((state) => state.deleteOpen);
  const setDeleteOpen = useFeedbackDetailStore((state) => state.setDeleteOpen);

  useEffect(() => {
    return () => {
      setDeleteOpen(false);
      setTopicToAdd("");
    };
  }, [id, setDeleteOpen, setTopicToAdd]);

  const itemQuery = useQuery({
    queryKey: ["feedback", "item", id],
    queryFn: () => api<Feedback>(`/feedback/${id}`),
  });
  const topicsQuery = useQuery({ queryKey: ["topics"], queryFn: () => api<Topic[]>("/topics") });

  // Moves and topic links: each answers the feedback, which replaces what the page shows.
  const change = useMutation({
    mutationFn: ({ method, path }: { method: Method; path: string }) => api<Feedback>(path, { method }),
    onSuccess: (item) => {
      queryClient.setQueryData(["feedback", "item", id], item);
      void queryClient.invalidateQueries({ queryKey: ["feedback"] });
    },
  });

  const remove = useMutation({
    mutationFn: () => api<void>(`/feedback/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["feedback"] });
      navigate(uiPath("/feedback"));
    },
    onSettled: () => setDeleteOpen(false),
  });

  if (itemQuery.isPending) return <Skeleton />;
  if (itemQuery.isError) return <Alert data-testid="feedback-alert">{itemQuery.error.message}</Alert>;

  const item = itemQuery.data;
  const topics = topicsQuery.data ?? [];
  const names = new Map(topics.map((topic) => [topic.id, topic.name]));
  const addable = topics.filter((topic) => !item.topicIds.includes(topic.id));
  const move = MOVE_LABELS[item.status];
  const message = change.error?.message ?? remove.error?.message;

  return (
    <>
      <PageHeader title="Feedback">
        <Link to={uiPath(`/feedback/${id}/edit`)} data-testid="feedback-edit" className={buttonVariants({ variant: "outline" })}>
          Edit
        </Link>
        <Button variant="danger" data-testid="feedback-delete" onClick={() => setDeleteOpen(true)}>
          Delete
        </Button>
      </PageHeader>

      {message ? <Alert data-testid="feedback-alert" className="mb-6">{message}</Alert> : null}

      <dl data-testid="feedback-detail" className="grid max-w-3xl grid-cols-[max-content_1fr] gap-x-8 gap-y-3 rounded-xl border border-border bg-card p-6 text-sm">
        <dt className="text-muted-foreground">Id</dt>
        <dd>{item.id}</dd>
        <dt className="text-muted-foreground">Score</dt>
        <dd>{item.score}</dd>
        <dt className="text-muted-foreground">Comment</dt>
        <dd className="whitespace-pre-wrap">{item.comment}</dd>
        <dt className="text-muted-foreground">Channel</dt>
        <dd>{item.channel}</dd>
        <dt className="text-muted-foreground">Areas</dt>
        <dd>{item.areas.join(", ")}</dd>
        <dt className="text-muted-foreground">Topic</dt>
        <dd>{item.topicIds.map((topicId) => names.get(topicId) ?? topicId).join(", ")}</dd>
        <dt className="text-muted-foreground">Customer email</dt>
        <dd>{item.customerEmail ?? ""}</dd>
        <dt className="text-muted-foreground">Received at</dt>
        <dd>{item.receivedAt}</dd>
        <dt className="text-muted-foreground">Sentiment</dt>
        <dd>{item.sentiment}</dd>
        <dt className="text-muted-foreground">Status</dt>
        <dd>{item.status}</dd>
      </dl>

      <section className="mt-8 grid max-w-3xl gap-6">
        <div className="space-y-3 rounded-xl border border-border bg-card p-5">
          <h2 className="font-semibold">Status</h2>
          {move ? (
            <Button
              data-testid={`feedback-action-${move.action}`}
              disabled={change.isPending}
              onClick={() => change.mutate({ method: "POST", path: `/feedback/${id}/${move.action}` })}
            >
              {move.label}
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">Closed feedback is kept as it is; reopen it to change it.</p>
          )}
        </div>

        <div className="space-y-3 rounded-xl border border-border bg-card p-5">
          <h2 className="font-semibold">Topics</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              data-testid="feedback-topic-select"
              aria-label="Topic to add"
              className="h-10 w-auto min-w-56"
              value={topicToAdd}
              onChange={(event) => setTopicToAdd(event.target.value)}
            >
              <option value="">Choose a topic</option>
              {addable.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </Select>
            <Button
              variant="outline"
              data-testid="feedback-topic-add"
              disabled={!topicToAdd || change.isPending}
              onClick={() => {
                change.mutate({ method: "PUT", path: `/feedback/${id}/topics/${topicToAdd}` });
                setTopicToAdd("");
              }}
            >
              Add topic
            </Button>
          </div>
          <ul className="flex flex-wrap gap-2">
            {item.topicIds.map((topicId) => (
              <li key={topicId}>
                <Button
                  variant="outline"
                  size="sm"
                  data-testid={`feedback-topic-remove-${topicId}`}
                  disabled={change.isPending}
                  onClick={() => change.mutate({ method: "DELETE", path: `/feedback/${id}/topics/${topicId}` })}
                >
                  Remove {names.get(topicId) ?? topicId}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {deleteOpen ? (
        <Dialog label="Delete feedback">
          <h2 className="text-lg font-semibold">Delete this feedback?</h2>
          <p className="mt-2 text-sm text-muted-foreground">Only new feedback can be deleted. This cannot be undone.</p>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" data-testid="feedback-confirm-delete" disabled={remove.isPending} onClick={() => remove.mutate()}>
              Delete
            </Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
