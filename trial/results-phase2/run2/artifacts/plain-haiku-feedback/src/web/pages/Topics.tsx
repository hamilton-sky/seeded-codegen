import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, ConfirmDialog, Field, Input, Loading, EmptyState, PageHeader } from "../components/ui";
import { Link, navigate } from "../lib/router";
import { api, errorMessage } from "../lib/api";
import { formatAverage } from "../lib/format";
import { invalidateAll, useTopic, useTopics } from "../lib/queries";
import type { Topic } from "../lib/types";

export function TopicsPage() {
  const topics = useTopics();
  const list = topics.data ?? [];
  return (
    <div aria-busy={topics.isPending} className="space-y-6">
      <PageHeader
        title="Topics"
        description="Labels the team makes up as it reads feedback."
        actions={
          <Button data-testid="topics-new" onClick={() => navigate("/ui/topics/new")}>
            New
          </Button>
        }
      />
      {topics.isPending && <Loading />}
      {topics.error && <Alert data-testid="topics-alert">{errorMessage(topics.error)}</Alert>}
      {topics.data && list.length === 0 && (
        <EmptyState data-testid="topics-empty">No topics yet. Add one to start tagging feedback.</EmptyState>
      )}
      {topics.data && list.length > 0 && (
        <Card className="overflow-x-auto p-0">
          <table data-testid="topics-table" className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Feedback count</th>
                <th className="px-4 py-3 font-medium">Average score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((topic) => (
                <tr key={topic.id} data-testid={`topics-row-${topic.id}`} className="hover:bg-accent/50">
                  <td className="px-4 py-3">
                    <Link to={`/ui/topics/${topic.id}`} className="font-medium text-primary hover:underline">
                      {topic.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 tabular-nums">{topic.feedbackCount}</td>
                  <td className="px-4 py-3 tabular-nums">{formatAverage(topic.averageScore)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

export function TopicFormPage({ id }: { id?: string }) {
  const existing = useTopic(id);
  if (id === undefined) return <TopicForm />;
  if (existing.isPending) return <Loading />;
  if (existing.error) return <Alert data-testid="topics-alert">{errorMessage(existing.error)}</Alert>;
  if (!existing.data) return null;
  return <TopicForm key={existing.data.id} topic={existing.data} />;
}

function TopicForm({ topic }: { topic?: Topic }) {
  const qc = useQueryClient();
  const [name, setName] = useState(topic?.name ?? "");
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | undefined>(undefined);

  const save = useMutation({
    mutationFn: (body: { name: string }) =>
      topic ? api<Topic>("PATCH", `/topics/${topic.id}`, body) : api<Topic>("POST", "/topics", body),
    onSuccess: (saved) => {
      qc.setQueryData(["topics", "one", saved.id], saved);
      invalidateAll(qc);
      navigate(`/ui/topics/${saved.id}`);
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (clean.length < 2 || clean.length > 40) {
      setNameError("Name must be 2 to 40 characters.");
      return;
    }
    setNameError(undefined);
    setFormError(undefined);
    save.mutate({ name: clean });
  };

  return (
    <div className="max-w-xl space-y-6">
      <PageHeader title={topic ? "Edit topic" : "New topic"} />
      <form onSubmit={submit} noValidate className="space-y-5">
        {formError && <Alert data-testid="topics-form-error">{formError}</Alert>}
        <Field id="topics-field-name" label="Name" error={nameError} hint="Two to forty characters, kept in lower case.">
          <Input
            id="topics-field-name"
            data-testid="topics-field-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-invalid={nameError ? "true" : undefined}
            aria-describedby={nameError ? "topics-field-name-error" : undefined}
          />
        </Field>
        <Button type="submit" data-testid="topics-submit" disabled={save.isPending}>
          {topic ? "Save" : "Create"}
        </Button>
      </form>
    </div>
  );
}

export function TopicDetailPage({ id }: { id: string }) {
  const qc = useQueryClient();
  const topic = useTopic(id);
  const [confirming, setConfirming] = useState(false);
  const [alertMessage, setAlertMessage] = useState<string | undefined>(undefined);

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/topics/${id}`),
    onSuccess: () => {
      invalidateAll(qc);
      navigate("/ui/topics");
    },
    onError: (err) => {
      setConfirming(false);
      setAlertMessage(errorMessage(err));
    },
  });

  if (topic.isPending) return <Loading />;
  if (topic.error) return <Alert data-testid="topics-alert">{errorMessage(topic.error)}</Alert>;
  const t = topic.data;
  if (!t) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.name}
        actions={
          <>
            <Button variant="outline" data-testid="topics-edit" onClick={() => navigate(`/ui/topics/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="danger" data-testid="topics-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />
      {alertMessage && <Alert data-testid="topics-alert">{alertMessage}</Alert>}
      <Card>
        <dl data-testid="topics-detail" className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
          <dt className="text-muted">Id</dt>
          <dd className="font-mono text-fg">{t.id}</dd>
          <dt className="text-muted">Name</dt>
          <dd className="text-fg">{t.name}</dd>
          <dt className="text-muted">Feedback count</dt>
          <dd className="text-fg tabular-nums">{t.feedbackCount}</dd>
          <dt className="text-muted">Average score</dt>
          <dd className="text-fg tabular-nums">{formatAverage(t.averageScore)}</dd>
        </dl>
      </Card>
      <ConfirmDialog
        open={confirming}
        title="Delete this topic?"
        message="It is taken off every piece of feedback that has it."
        confirmTestId="topics-confirm-delete"
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}
