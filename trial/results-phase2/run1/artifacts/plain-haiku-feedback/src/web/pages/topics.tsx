import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Empty,
  Field,
  Input,
  Loading,
  Page,
  PageHeading,
  buttonVariants,
  tdClass,
  thClass,
} from "../components/ui";
import { enc, messageOf, request } from "../lib/api";
import { Link, navigate } from "../lib/router";
import { useInvalidateAll, useTopic, useTopicFeedback, useTopics } from "../lib/hooks";
import type { Topic } from "../lib/types";
import { FeedbackTable } from "./feedback";

function averageText(value: number | null): string {
  return value === null ? "" : value.toFixed(2);
}

export function TopicsListPage() {
  const topics = useTopics();

  return (
    <Page>
      <PageHeading
        title="Topics"
        actions={
          <Link to="/ui/topics/new" data-testid="topics-new" className={buttonVariants({ variant: "default" })}>
            New
          </Link>
        }
      />
      {topics.isPending ? (
        <Loading />
      ) : topics.isError ? (
        <Alert testId="topics-alert">{messageOf(topics.error)}</Alert>
      ) : topics.data.length === 0 ? (
        <Empty testId="topics-empty">No topics yet. Add one from a piece of feedback or with New.</Empty>
      ) : (
        <DataTable testId="topics-table">
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Feedback count</th>
              <th className={thClass}>Average score</th>
            </tr>
          </thead>
          <tbody>
            {topics.data.map((topic) => (
              <tr key={topic.id} data-testid={`topics-row-${topic.id}`} className="border-t border-border hover:bg-accent/40">
                <td className={tdClass}>
                  <Link to={`/ui/topics/${enc(topic.id)}`} className="text-primary underline-offset-4 hover:underline">
                    {topic.name}
                  </Link>
                </td>
                <td className={tdClass}>{topic.feedbackCount}</td>
                <td className={tdClass}>{averageText(topic.averageScore)}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </Page>
  );
}

export function TopicFormPage({ id }: { id?: string }) {
  const editing = id !== undefined;
  const existing = useTopic(id ?? "", editing);
  const invalidate = useInvalidateAll();
  const [typed, setTyped] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: { name: string }) =>
      editing
        ? request<Topic>("PATCH", `/topics/${enc(id ?? "")}`, body)
        : request<Topic>("POST", "/topics", body),
    onSuccess: async (topic) => {
      await invalidate();
      navigate(`/ui/topics/${enc(topic.id)}`);
    },
    onError: (error) => setFormError(messageOf(error)),
  });

  if (editing && existing.isPending) {
    return <Loading />;
  }
  if (editing && !existing.data) {
    return <Alert testId="topics-alert">{messageOf(existing.error)}</Alert>;
  }

  const name = typed ?? existing.data?.name ?? "";

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const length = name.length;
    if (length < 2 || length > 40) {
      setFieldError("Name must be 2 to 40 characters");
      return;
    }
    setFieldError(undefined);
    save.mutate({ name });
  };

  return (
    <Page>
      <PageHeading title={editing ? "Edit topic" : "New topic"} />
      <form onSubmit={onSubmit} noValidate className="grid max-w-xl gap-4 rounded-xl border border-border bg-card p-6 shadow-sm">
        {formError ? <Alert testId="topics-form-error">{formError}</Alert> : null}
        <Field id="topics-field-name" label="Name" error={fieldError}>
          <Input
            id="topics-field-name"
            data-testid="topics-field-name"
            type="text"
            value={name}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? "topics-field-name-error" : undefined}
            onChange={(event) => setTyped(event.target.value)}
          />
        </Field>
        <div className="flex gap-2">
          <Button type="submit" data-testid="topics-submit" disabled={save.isPending}>
            {editing ? "Save" : "Create"}
          </Button>
          <Link to={editing ? `/ui/topics/${enc(id ?? "")}` : "/ui/topics"} className={buttonVariants({ variant: "outline" })}>
            Cancel
          </Link>
        </div>
      </form>
    </Page>
  );
}

export function TopicDetailPage({ id }: { id: string }) {
  const topic = useTopic(id);
  const feedback = useTopicFeedback(id);
  const invalidate = useInvalidateAll();
  const [confirming, setConfirming] = useState(false);

  const remove = useMutation({
    mutationFn: () => request<void>("DELETE", `/topics/${enc(id)}`),
    onSuccess: async () => {
      await invalidate();
      navigate("/ui/topics");
    },
    onSettled: () => setConfirming(false),
  });

  if (topic.isPending) {
    return <Loading testId="topics-loading" />;
  }
  if (!topic.data) {
    return <Alert testId="topics-alert">{messageOf(topic.error)}</Alert>;
  }
  const t = topic.data;

  return (
    <Page>
      <PageHeading
        title={t.name}
        actions={
          <>
            <Link to={`/ui/topics/${enc(id)}/edit`} data-testid="topics-edit" className={buttonVariants({ variant: "outline" })}>
              Edit
            </Link>
            <Button variant="danger" data-testid="topics-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />
      {remove.error ? <Alert testId="topics-alert">{messageOf(remove.error)}</Alert> : null}
      <Card className="p-6">
        <dl data-testid="topics-detail" className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <dt className="text-sm text-muted-foreground">Id</dt>
          <dd className="text-sm">{t.id}</dd>
          <dt className="text-sm text-muted-foreground">Name</dt>
          <dd className="text-sm">{t.name}</dd>
          <dt className="text-sm text-muted-foreground">Feedback count</dt>
          <dd className="text-sm">{t.feedbackCount}</dd>
          <dt className="text-sm text-muted-foreground">Average score</dt>
          <dd className="text-sm">{averageText(t.averageScore)}</dd>
        </dl>
      </Card>

      <section className="grid gap-2">
        <h2 className="text-lg font-semibold">Feedback with this topic</h2>
        {feedback.isPending ? (
          <Loading />
        ) : feedback.isError ? (
          <Alert testId="topics-feedback-alert">{messageOf(feedback.error)}</Alert>
        ) : (
          <FeedbackTable
            items={feedback.data}
            topicNames={new Map()}
            showTopic={false}
            emptyText="No feedback has this topic yet."
          />
        )}
      </section>

      <ConfirmDialog
        open={confirming}
        title="Delete this topic?"
        message="It is taken off every piece of feedback that has it. A topic on closed feedback cannot be deleted."
        confirmLabel="Delete"
        confirmTestId="topics-confirm-delete"
        pending={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </Page>
  );
}
