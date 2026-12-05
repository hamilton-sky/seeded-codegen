import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { FeedbackTable } from "./FeedbackPages";
import { api, errorMessage, type Feedback, type Topic } from "./lib";
import { Link, navigate, ui } from "./router";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DescriptionList,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  rowClass,
  Table,
  Td,
  Th,
} from "./ui";

const showAverage = (value: number | null): string => (value === null ? "" : String(value));

export function TopicList() {
  const topics = useQuery({ queryKey: ["topics"], queryFn: () => api<Topic[]>("/topics") });
  return (
    <div>
      <PageHeader
        title="Topics"
        description="Tags the team makes up as it goes, with how happy their feedback is."
        actions={
          <Button data-testid="topics-new" onClick={() => navigate(ui("/topics/new"))}>
            New
          </Button>
        }
      />
      <Card className="overflow-hidden">
        {topics.isPending ? (
          <div className="p-4">
            <LoadingBlock />
          </div>
        ) : topics.isError ? (
          <div className="p-4">
            <Alert data-testid="topics-alert">{errorMessage(topics.error)}</Alert>
          </div>
        ) : topics.data.length === 0 ? (
          <div data-testid="topics-empty" className="p-10 text-center text-sm text-muted-foreground">
            No topics yet. Make one up the first time feedback needs it.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table data-testid="topics-table">
              <thead className="bg-muted/50">
                <tr>
                  <Th>Name</Th>
                  <Th>Feedback count</Th>
                  <Th>Average score</Th>
                </tr>
              </thead>
              <tbody>
                {topics.data.map((topic) => (
                  <tr key={topic.id} data-testid={`topics-row-${topic.id}`} className={rowClass}>
                    <Td>
                      <Link to={ui(`/topics/${topic.id}`)} className="font-medium text-primary hover:underline">
                        {topic.name}
                      </Link>
                    </Td>
                    <Td className="tabular-nums">{topic.feedbackCount}</Td>
                    <Td className="tabular-nums">{showAverage(topic.averageScore)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}

function TopicForm({ topic }: { topic?: Topic }) {
  const client = useQueryClient();
  const [name, setName] = useState(topic?.name ?? "");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const save = useMutation({
    mutationFn: (value: string) =>
      topic
        ? api<Topic>(`/topics/${topic.id}`, { method: "PATCH", body: JSON.stringify({ name: value }) })
        : api<Topic>("/topics", { method: "POST", body: JSON.stringify({ name: value }) }),
    onSuccess: (saved) => {
      client.setQueryData(["topics", saved.id], saved);
      void client.invalidateQueries({ queryKey: ["topics"] });
      void client.invalidateQueries({ queryKey: ["feedback"] });
      navigate(ui(`/topics/${saved.id}`));
    },
  });

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 40) {
      setFieldError("Name must be 2 to 40 characters");
      return;
    }
    setFieldError(undefined);
    save.mutate(trimmed);
  }

  return (
    <Card className="max-w-xl p-6">
      <form noValidate onSubmit={submit} className="flex flex-col gap-5">
        {save.isError ? <Alert data-testid="topics-form-error">{errorMessage(save.error)}</Alert> : null}
        <Field id="topics-field-name" label="Name" error={fieldError} hint="Kept in lower case, like “late driver”.">
          <Input
            id="topics-field-name"
            data-testid="topics-field-name"
            type="text"
            value={name}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? "topics-field-name-error" : undefined}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <div className="flex gap-2">
          <Button type="submit" data-testid="topics-submit" disabled={save.isPending}>
            {topic ? "Save" : "Create"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => navigate(topic ? ui(`/topics/${topic.id}`) : ui("/topics"))}
          >
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function TopicNew() {
  return (
    <div>
      <PageHeader title="New topic" />
      <TopicForm />
    </div>
  );
}

function useTopic(id: string) {
  return useQuery({ queryKey: ["topics", id], queryFn: () => api<Topic>(`/topics/${encodeURIComponent(id)}`) });
}

export function TopicEdit({ id }: { id: string }) {
  const topic = useTopic(id);
  return (
    <div>
      <PageHeader title="Edit topic" />
      {topic.isPending ? (
        <LoadingBlock rows={2} />
      ) : topic.isError ? (
        <Alert data-testid="topics-alert">{errorMessage(topic.error)}</Alert>
      ) : (
        <TopicForm key={topic.data.id} topic={topic.data} />
      )}
    </div>
  );
}

export function TopicDetail({ id }: { id: string }) {
  const client = useQueryClient();
  const topic = useTopic(id);
  const feedback = useQuery({
    queryKey: ["feedback", "by-topic", id],
    queryFn: () => api<Feedback[]>(`/topics/${encodeURIComponent(id)}/feedback`),
    enabled: topic.isSuccess,
  });
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => api<void>(`/topics/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirming(false);
      client.removeQueries({ queryKey: ["topics", id] });
      void client.invalidateQueries({ queryKey: ["topics"] });
      void client.invalidateQueries({ queryKey: ["feedback"] });
      navigate(ui("/topics"));
    },
    onError: () => setConfirming(false),
  });

  if (topic.isPending) return <LoadingBlock rows={4} />;
  if (topic.isError)
    return (
      <div>
        <PageHeader title="Topic" />
        <Alert data-testid="topics-alert">{errorMessage(topic.error)}</Alert>
      </div>
    );
  const row = topic.data;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={row.name}
        description="A topic and the feedback tagged with it."
        actions={
          <>
            <Button variant="outline" data-testid="topics-edit" onClick={() => navigate(ui(`/topics/${row.id}/edit`))}>
              Edit
            </Button>
            <Button variant="destructive" data-testid="topics-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />
      {remove.isError ? <Alert data-testid="topics-alert">{errorMessage(remove.error)}</Alert> : null}
      <Card className="p-6">
        <DescriptionList
          testId="topics-detail"
          items={[
            { label: "Id", value: row.id },
            { label: "Name", value: row.name },
            { label: "Feedback count", value: row.feedbackCount },
            { label: "Average score", value: showAverage(row.averageScore) },
          ]}
        />
      </Card>
      <Card className="overflow-hidden">
        <h2 className="px-5 pt-4 pb-2 text-base font-semibold">Feedback with this topic</h2>
        {feedback.isPending ? (
          <div className="p-4">
            <LoadingBlock rows={2} />
          </div>
        ) : feedback.isError ? (
          <div className="p-4">
            <Alert data-testid="feedback-alert">{errorMessage(feedback.error)}</Alert>
          </div>
        ) : feedback.data.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-muted-foreground">No feedback has this topic yet.</p>
        ) : (
          <FeedbackTable items={feedback.data} />
        )}
      </Card>
      <ConfirmDialog
        open={confirming}
        title="Delete this topic?"
        message="It is taken off every piece of feedback that has it."
        confirmTestId="topics-confirm-delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
