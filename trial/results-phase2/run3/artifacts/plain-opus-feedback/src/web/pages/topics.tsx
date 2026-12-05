import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api, errorText, Link, navigate, show, type Feedback, type Topic } from "../lib";
import { DeleteDialog, DetailList, FeedbackTable, useTopics } from "../common";
import { Alert, Button, Card, FadeIn, Field, Input, PageHeader, Skeleton, tableCls } from "../ui";

export function TopicList() {
  const q = useTopics();
  return (
    <FadeIn>
      <PageHeader title="Topics">
        <Button data-testid="topics-new" onClick={() => navigate("/ui/topics/new")}>
          New
        </Button>
      </PageHeader>
      {q.isPending ? (
        <Skeleton />
      ) : q.error ? (
        <Alert data-testid="topics-alert">{errorText(q.error)}</Alert>
      ) : q.data.length === 0 ? (
        <Card data-testid="topics-empty" className="p-10 text-center text-muted-foreground">
          No topics yet. Make one up as you tag feedback.
        </Card>
      ) : (
        <div className={tableCls.wrap} data-testid="topics-table">
          <table className={tableCls.table}>
            <thead>
              <tr>
                <th className={tableCls.th}>Name</th>
                <th className={tableCls.th}>Feedback count</th>
                <th className={tableCls.th}>Average score</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((t) => (
                <tr key={t.id} data-testid={`topics-row-${t.id}`} className={tableCls.tr}>
                  <td className={tableCls.td}>
                    <Link to={`/ui/topics/${t.id}`} className="font-medium text-primary hover:underline">
                      {t.name}
                    </Link>
                  </td>
                  <td className={`${tableCls.td} tabular-nums`}>{t.feedbackCount}</td>
                  <td className={`${tableCls.td} tabular-nums`}>{show(t.averageScore)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </FadeIn>
  );
}

const useTopicDrafts = create<{ names: Record<string, string>; set: (key: string, name: string) => void }>((set) => ({
  names: {},
  set: (key, name) => set((s) => ({ names: { ...s.names, [key]: name } })),
}));

export function TopicForm({ id }: { id?: string }) {
  const qc = useQueryClient();
  const existing = useQuery({ queryKey: ["topics", id], queryFn: () => api<Topic>(`/topics/${id}`), enabled: !!id });
  const store = useTopicDrafts();
  const key = id ?? "new";
  const draft = { name: store.names[key] ?? "", set: (name: string) => store.set(key, name) };
  const [loaded, setLoaded] = React.useState(!id);
  const [fieldError, setFieldError] = React.useState<string>();
  const [formError, setFormError] = React.useState<string>();

  React.useEffect(() => {
    if (id && existing.data && !loaded) {
      draft.set(existing.data.name);
      setLoaded(true);
    }
  }, [id, existing.data, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: (name: string) =>
      api<Topic>(id ? `/topics/${id}` : "/topics", { method: id ? "PATCH" : "POST", body: JSON.stringify({ name }) }),
    onSuccess: (t) => {
      qc.setQueryData(["topics", t.id], t);
      qc.invalidateQueries({ queryKey: ["topics"] });
      draft.set("");
      navigate(`/ui/topics/${t.id}`);
    },
    onError: (e) => setFormError(errorText(e)),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(undefined);
    const name = draft.name.trim();
    if (name.length < 2 || name.length > 40) {
      setFieldError("Name must be 2 to 40 characters.");
      return;
    }
    setFieldError(undefined);
    save.mutate(name);
  };

  if (id && existing.error) return <Alert data-testid="topics-alert">{errorText(existing.error)}</Alert>;
  if (!loaded) return <Skeleton />;

  return (
    <FadeIn className="max-w-lg">
      <PageHeader title={id ? "Edit topic" : "New topic"} />
      <Card className="p-6">
        <form onSubmit={submit} noValidate className="space-y-5">
          {formError && <Alert data-testid="topics-form-error">{formError}</Alert>}
          <Field id="topics-field-name" label="Name" error={fieldError} hint="2 to 40 characters, kept in lower case.">
            <Input
              id="topics-field-name"
              data-testid="topics-field-name"
              type="text"
              value={draft.name}
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? "topics-field-name-error" : undefined}
              onChange={(e) => draft.set(e.target.value)}
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" data-testid="topics-submit" disabled={save.isPending}>
              {id ? "Save" : "Create"}
            </Button>
            <Button variant="outline" onClick={() => navigate(id ? `/ui/topics/${id}` : "/ui/topics")}>
              Cancel
            </Button>
          </div>
        </form>
      </Card>
    </FadeIn>
  );
}

export function TopicDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["topics", id], queryFn: () => api<Topic>(`/topics/${id}`) });
  const fb = useQuery({ queryKey: ["topics", id, "feedback"], queryFn: () => api<Feedback[]>(`/topics/${id}/feedback`), enabled: !!q.data });
  const [alert, setAlert] = React.useState<string>();
  const del = useMutation({
    mutationFn: () => api<void>(`/topics/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ["topics", id] });
      qc.invalidateQueries({ queryKey: ["topics"] });
      qc.invalidateQueries({ queryKey: ["feedback"] });
      navigate("/ui/topics");
    },
    onError: (e) => setAlert(errorText(e)),
  });

  if (q.isPending) return <Skeleton />;
  if (q.error) return <Alert data-testid="topics-alert">{errorText(q.error)}</Alert>;
  const t = q.data;
  return (
    <FadeIn className="space-y-6">
      <PageHeader title={t.name}>
        <Button variant="outline" data-testid="topics-edit" onClick={() => navigate(`/ui/topics/${id}/edit`)}>
          Edit
        </Button>
        <DeleteDialog path="topics" what="this topic" pending={del.isPending} onConfirm={() => del.mutate()} />
      </PageHeader>
      {alert && <Alert data-testid="topics-alert">{alert}</Alert>}
      <Card className="p-6">
        <DetailList
          path="topics"
          items={[
            ["Id", t.id],
            ["Name", t.name],
            ["Feedback count", show(t.feedbackCount)],
            ["Average score", show(t.averageScore)],
          ]}
        />
      </Card>
      <section>
        <h2 className="mb-3 text-lg font-semibold">Feedback with this topic</h2>
        {fb.isPending ? (
          <Skeleton rows={2} />
        ) : fb.error ? (
          <Alert>{errorText(fb.error)}</Alert>
        ) : fb.data.length === 0 ? (
          <Card className="p-6 text-sm text-muted-foreground">No feedback has this topic yet.</Card>
        ) : (
          <FeedbackTable rows={fb.data} hideTopics />
        )}
      </section>
    </FadeIn>
  );
}
