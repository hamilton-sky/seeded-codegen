import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Checkbox, Form, PageHeader, Skeleton, TextField } from "panel-frame-ui";
import { createTodoSchema, replaceTodoSchema } from "../../shared/todos.ts";
import { api, errorMessage } from "../api.ts";
import { navigate } from "../router.tsx";

type FieldErrors = { title?: string; completed?: string };

export function TodoForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const [title, setTitle] = useState("");
  const [completed, setCompleted] = useState(false);
  const [loading, setLoading] = useState(editing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    let active = true;
    api
      .get(id)
      .then((todo) => {
        if (!active) return;
        setTitle(todo.title);
        setCompleted(todo.completed);
      })
      .catch((error) => active && setLoadError(errorMessage(error)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const schema = editing ? replaceTodoSchema : createTodoSchema;
    const parsed = schema.safeParse({ title, completed });
    if (!parsed.success) {
      const errors: FieldErrors = {};
      const general: string[] = [];
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if ((key === "title" || key === "completed") && !errors[key]) errors[key] = issue.message;
        else if (key !== "title" && key !== "completed") general.push(issue.message);
      }
      setFieldErrors(errors);
      if (general.length) setFormError(general.join("; "));
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      const body = { title: parsed.data.title, completed: parsed.data.completed ?? false };
      const saved = id ? await api.replace(id, body) : await api.create(body);
      navigate(`/todos/${saved.id}`);
    } catch (error) {
      setFormError(errorMessage(error));
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title={editing ? "Edit todo" : "New todo"} />
      {loading && (
        <div aria-busy="true" aria-label="Loading todo">
          <Skeleton />
          <Skeleton />
        </div>
      )}
      {loadError && (
        <Alert tone="error" data-testid="todos-alert" role="alert">
          {loadError}
        </Alert>
      )}
      {!loading && !loadError && (
        <Form
          noValidate
          onSubmit={submit}
          busy={saving}
          error={formError ? <span data-testid="todos-form-error">{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" data-testid="todos-submit" disabled={saving}>
                {editing ? "Save" : "Create"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => navigate(editing ? `/todos/${id}` : "/todos")}
              >
                Cancel
              </Button>
            </>
          }
        >
          <TextField
            label="Title"
            id="todos-field-title"
            data-testid="todos-field-title"
            name="title"
            type="text"
            value={title}
            error={fieldErrors.title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <Checkbox
            label="Completed"
            id="todos-field-completed"
            data-testid="todos-field-completed"
            name="completed"
            checked={completed}
            error={fieldErrors.completed}
            onChange={(event) => setCompleted(event.target.checked)}
          />
        </Form>
      )}
    </>
  );
}
