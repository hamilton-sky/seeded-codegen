import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { Alert, Button, Dialog, FieldError, Input, Label, PageHeader, Skeleton, buttonVariants } from "../components/ui";
import { api } from "../lib/api";
import { Link, navigate, uiPath } from "../lib/router";
import { type Topic } from "../lib/types";

export function TopicListPage() {
  const query = useQuery({ queryKey: ["topics"], queryFn: () => api<Topic[]>("/topics") });

  return (
    <>
      <PageHeader title="Topics">
        <Link to={uiPath("/topics/new")} data-testid="topics-new" className={buttonVariants()}>
          New
        </Link>
      </PageHeader>
      <div aria-busy={query.isPending || undefined}>
        {query.isError ? (
          <Alert data-testid="topics-alert">{query.error.message}</Alert>
        ) : query.isPending ? (
          <Skeleton />
        ) : query.data.length === 0 ? (
          <p data-testid="topics-empty" className="rounded-xl border border-border bg-card p-6 text-center text-muted-foreground">
            No topics yet.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table data-testid="topics-table" className="w-full text-left text-sm">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Feedback count</th>
                  <th className="px-3 py-2 font-medium">Average score</th>
                </tr>
              </thead>
              <tbody>
                {query.data.map((topic) => (
                  <tr key={topic.id} data-testid={`topics-row-${topic.id}`} className="border-t border-border hover:bg-accent/50">
                    <td className="px-3 py-2">
                      <Link to={uiPath(`/topics/${topic.id}`)} className="text-primary hover:underline">
                        {topic.name}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{topic.feedbackCount}</td>
                    <td className="px-3 py-2">{topic.averageScore ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

export function TopicDetailPage({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const query = useQuery({ queryKey: ["topic", id], queryFn: () => api<Topic>(`/topics/${id}`) });

  const remove = useMutation({
    mutationFn: () => api<void>(`/topics/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["topics"] });
      void queryClient.invalidateQueries({ queryKey: ["feedback"] });
      navigate(uiPath("/topics"));
    },
    onSettled: () => setConfirmOpen(false),
  });

  if (query.isPending) return <Skeleton />;
  if (query.isError) return <Alert data-testid="topics-alert">{query.error.message}</Alert>;

  const topic = query.data;
  return (
    <>
      <PageHeader title="Topic">
        <Link to={uiPath(`/topics/${id}/edit`)} data-testid="topics-edit" className={buttonVariants({ variant: "outline" })}>
          Edit
        </Link>
        <Button variant="danger" data-testid="topics-delete" onClick={() => setConfirmOpen(true)}>
          Delete
        </Button>
      </PageHeader>

      {remove.error ? <Alert data-testid="topics-alert" className="mb-6">{remove.error.message}</Alert> : null}

      <dl data-testid="topics-detail" className="grid max-w-2xl grid-cols-[max-content_1fr] gap-x-8 gap-y-3 rounded-xl border border-border bg-card p-6 text-sm">
        <dt className="text-muted-foreground">Id</dt>
        <dd>{topic.id}</dd>
        <dt className="text-muted-foreground">Name</dt>
        <dd>{topic.name}</dd>
        <dt className="text-muted-foreground">Feedback count</dt>
        <dd>{topic.feedbackCount}</dd>
        <dt className="text-muted-foreground">Average score</dt>
        <dd>{topic.averageScore ?? ""}</dd>
      </dl>

      {confirmOpen ? (
        <Dialog label="Delete topic">
          <h2 className="text-lg font-semibold">Delete this topic?</h2>
          <p className="mt-2 text-sm text-muted-foreground">It is taken off every open feedback that has it.</p>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" data-testid="topics-confirm-delete" disabled={remove.isPending} onClick={() => remove.mutate()}>
              Delete
            </Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

export function TopicFormPage({ mode, id }: { mode: "create" | "edit"; id?: string }) {
  const query = useQuery({
    queryKey: ["topic", id],
    queryFn: () => api<Topic>(`/topics/${id}`),
    enabled: mode === "edit" && Boolean(id),
  });

  if (mode === "edit") {
    if (query.isError) return <Alert data-testid="topics-alert">{query.error.message}</Alert>;
    if (!query.data) return <Skeleton />;
  }

  return <TopicForm key={query.data?.id ?? "new"} mode={mode} topic={query.data ?? null} />;
}

function TopicForm({ mode, topic }: { mode: "create" | "edit"; topic: Topic | null }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(topic?.name ?? "");
  const [error, setError] = useState<string | undefined>(undefined);

  const save = useMutation({
    mutationFn: (body: { name: string }) =>
      mode === "create"
        ? api<Topic>("/topics", { method: "POST", body: JSON.stringify(body) })
        : api<Topic>(`/topics/${topic?.id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["topics"] });
      void queryClient.invalidateQueries({ queryKey: ["topic"] });
      navigate(uiPath(`/topics/${saved.id}`));
    },
  });

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 40) {
      setError("Name must be 2 to 40 characters");
      return;
    }
    setError(undefined);
    save.mutate({ name: trimmed });
  }

  return (
    <>
      <PageHeader title={mode === "create" ? "New topic" : "Edit topic"}>
        <Link to={mode === "create" ? uiPath("/topics") : uiPath(`/topics/${topic?.id}`)} className={buttonVariants({ variant: "outline" })}>
          Cancel
        </Link>
      </PageHeader>
      <form noValidate onSubmit={onSubmit} className="grid max-w-xl gap-5 rounded-xl border border-border bg-card p-6">
        {save.isError ? <Alert data-testid="topics-form-error">{save.error.message}</Alert> : null}
        <div className="space-y-1.5">
          <Label htmlFor="topics-field-name">Name</Label>
          <Input
            id="topics-field-name"
            data-testid="topics-field-name"
            aria-invalid={error ? true : undefined}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <FieldError id="topics-field-name-error">{error}</FieldError>
        </div>
        <div className="flex justify-end">
          <Button type="submit" data-testid="topics-submit" disabled={save.isPending}>
            {mode === "create" ? "Create" : "Save"}
          </Button>
        </div>
      </form>
    </>
  );
}
