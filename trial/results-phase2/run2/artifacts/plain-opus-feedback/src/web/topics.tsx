import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api, errorText, Link, navigate, type Feedback, type Topic } from "./lib";
import { Alert, Button, Card, ConfirmDialog, FadeIn, Field, Input, Loading, PageHeader } from "./ui";
import { FeedbackTable } from "./feedback";

export function useTopics() {
  return useQuery({ queryKey: ["topics"], queryFn: () => api<Topic[]>("GET", "/topics") });
}

const th = "px-4 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground";
const td = "px-4 py-2.5 align-top";

export function TopicList() {
  const q = useTopics();
  return (
    <>
      <PageHeader title="Topics">
        <Link href="/ui/topics/new" tabIndex={-1}>
          <Button data-testid="topics-new">New</Button>
        </Link>
      </PageHeader>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <Alert data-testid="topics-alert">{errorText(q.error)}</Alert>
      ) : q.data.length === 0 ? (
        <Card data-testid="topics-empty" className="p-10 text-center text-muted-foreground">
          No topics yet. Make one up as you read feedback, like “late driver”.
        </Card>
      ) : (
        <FadeIn>
          <Card className="overflow-x-auto" data-testid="topics-table">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/50">
                <tr>
                  <th className={th}>Name</th>
                  <th className={th}>Feedback count</th>
                  <th className={th}>Average score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {q.data.map((t) => (
                  <tr key={t.id} data-testid={`topics-row-${t.id}`} className="transition-colors hover:bg-muted/40">
                    <td className={td}>
                      <Link href={`/ui/topics/${t.id}`} className="font-medium text-primary hover:underline">
                        {t.name}
                      </Link>
                    </td>
                    <td className={td + " tabular-nums"}>{t.feedbackCount}</td>
                    <td className={td + " tabular-nums"}>{t.averageScore === null ? "" : String(t.averageScore)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </FadeIn>
      )}
    </>
  );
}

export function TopicDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["topic", id], queryFn: () => api<Topic>("GET", `/topics/${id}`) });
  const fq = useQuery({
    queryKey: ["topic-feedback", id],
    queryFn: () => api<Feedback[]>("GET", `/topics/${id}/feedback`),
    enabled: q.isSuccess,
  });
  const [confirm, setConfirm] = useState(false);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/topics/${id}`),
    onSuccess: async () => {
      setConfirm(false);
      qc.removeQueries({ queryKey: ["topic", id] });
      await qc.invalidateQueries();
      navigate("/ui/topics");
    },
    onError: () => setConfirm(false),
  });
  if (q.isPending) return <Loading />;
  if (q.isError) return <Alert data-testid="topics-alert">{errorText(q.error)}</Alert>;
  const t = q.data;
  return (
    <FadeIn>
      <PageHeader title={`Topic: ${t.name}`}>
        <Link href={`/ui/topics/${id}/edit`} tabIndex={-1}>
          <Button variant="outline" data-testid="topics-edit">
            Edit
          </Button>
        </Link>
        <Button variant="destructive" data-testid="topics-delete" onClick={() => setConfirm(true)}>
          Delete
        </Button>
      </PageHeader>
      {del.isError ? (
        <Alert data-testid="topics-alert" className="mb-4">
          {errorText(del.error)}
        </Alert>
      ) : null}
      <Card className="p-5">
        <dl data-testid="topics-detail" className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-3 text-sm">
          <dt className="text-muted-foreground">Id</dt>
          <dd className="font-mono text-xs leading-5">{t.id}</dd>
          <dt className="text-muted-foreground">Name</dt>
          <dd>{t.name}</dd>
          <dt className="text-muted-foreground">Feedback count</dt>
          <dd className="tabular-nums">{t.feedbackCount}</dd>
          <dt className="text-muted-foreground">Average score</dt>
          <dd className="tabular-nums">{t.averageScore === null ? "" : String(t.averageScore)}</dd>
        </dl>
      </Card>
      <h2 className="mb-3 mt-8 text-lg font-semibold">Feedback with this topic</h2>
      {fq.isPending ? (
        <Loading />
      ) : fq.isError ? (
        <Alert data-testid="feedback-alert">{errorText(fq.error)}</Alert>
      ) : fq.data.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">No feedback has this topic yet.</Card>
      ) : (
        <FeedbackTable rows={fq.data} hideTopics />
      )}
      <ConfirmDialog
        open={confirm}
        title="Delete this topic?"
        message="It is taken off every piece of feedback that has it."
        confirmTestId="topics-confirm-delete"
        busy={del.isPending}
        onConfirm={() => del.mutate()}
        onCancel={() => setConfirm(false)}
      />
    </FadeIn>
  );
}

const useTopicDraft = create<{ name: string; setName: (v: string) => void }>((set) => ({
  name: "",
  setName: (name) => set({ name }),
}));

export function TopicForm({ id }: { id?: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["topic", id],
    queryFn: () => api<Topic>("GET", `/topics/${id}`),
    enabled: id !== undefined,
  });
  if (id !== undefined) {
    if (q.isPending) return <Loading />;
    if (q.isError) return <Alert data-testid="topics-alert">{errorText(q.error)}</Alert>;
  }
  return <TopicFormInner key={id ?? "new"} id={id} initial={q.data?.name} qc={qc} />;
}

function TopicFormInner({
  id,
  initial,
  qc,
}: {
  id?: string;
  initial?: string;
  qc: ReturnType<typeof useQueryClient>;
}) {
  const draft = useTopicDraft();
  const [editName, setEditName] = useState(initial ?? "");
  const name = id ? editName : draft.name;
  const setName = id ? setEditName : draft.setName;
  const [fieldError, setFieldError] = useState<string>();
  const save = useMutation({
    mutationFn: (body: { name: string }) =>
      id ? api<Topic>("PATCH", `/topics/${id}`, body) : api<Topic>("POST", "/topics", body),
    onSuccess: async (t) => {
      if (!id) draft.setName("");
      qc.setQueryData(["topic", t.id], t);
      await qc.invalidateQueries({ predicate: (qq) => qq.queryKey[0] !== "topic" || qq.queryKey[1] !== t.id });
      navigate(`/ui/topics/${t.id}`);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim().replace(/\s+/g, " ");
    if (n.length < 2 || n.length > 40) {
      setFieldError("Name must be 2 to 40 characters");
      return;
    }
    setFieldError(undefined);
    save.mutate({ name: n });
  };
  return (
    <FadeIn>
      <PageHeader title={id ? "Edit topic" : "New topic"} />
      <Card className="max-w-xl p-6">
        <form onSubmit={submit} noValidate className="space-y-5">
          {save.isError ? <Alert data-testid="topics-form-error">{errorText(save.error)}</Alert> : null}
          <Field id="topics-field-name" label="Name" error={fieldError} hint="2 to 40 characters, kept in lower case">
            <Input
              id="topics-field-name"
              data-testid="topics-field-name"
              type="text"
              value={name}
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? "topics-field-name-error" : undefined}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" data-testid="topics-submit" disabled={save.isPending}>
              {id ? "Save" : "Create"}
            </Button>
            <Link href={id ? `/ui/topics/${id}` : "/ui/topics"} tabIndex={-1}>
              <Button variant="ghost">Cancel</Button>
            </Link>
          </div>
        </form>
      </Card>
    </FadeIn>
  );
}
