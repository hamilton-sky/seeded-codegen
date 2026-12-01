import { useEffect, useState, type FormEvent } from "react";
import { createTodoSchema } from "../shared/todo.ts";
import type { Todo } from "../shared/todo.ts";
import { request } from "./api.ts";
import { Alert, NavLink, type Navigate } from "./ui.tsx";

interface FormProps {
  mode: "new" | "edit";
  id?: string;
  navigate: Navigate;
}

export function TodoForm({ mode, id, navigate }: FormProps) {
  const editing = mode === "edit";
  const [loading, setLoading] = useState(editing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [completed, setCompleted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ title?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing || !id) {
      return;
    }
    let active = true;
    request<Todo>("GET", `/${id}`).then((result) => {
      if (!active) {
        return;
      }
      if (result.ok) {
        setTitle(result.data.title);
        setCompleted(result.data.completed);
      } else {
        setLoadError(result.error);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [editing, id]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    // Same rules as the server, from the shared schema. Nothing is sent when they fail.
    const checked = createTodoSchema.safeParse({ title, completed });
    if (!checked.success) {
      const errors: { title?: string } = {};
      let other: string | null = null;
      for (const issue of checked.error.issues) {
        if (issue.path[0] === "title") {
          errors.title = issue.message;
        } else {
          other = issue.message;
        }
      }
      setFieldErrors(errors);
      setFormError(other);
      return;
    }

    setFieldErrors({});
    setSaving(true);
    const body = { title: checked.data.title, completed: checked.data.completed };
    const result = editing
      ? await request<Todo>("PUT", `/${id ?? ""}`, body)
      : await request<Todo>("POST", "", body);
    setSaving(false);

    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    navigate(`/ui/todos/${result.data.id}`);
  }

  return (
    <section>
      <h1>{editing ? "Edit todo" : "New todo"}</h1>

      <div aria-busy={loading ? "true" : undefined}>
        {loading ? (
          "Loading…"
        ) : loadError !== null ? (
          <Alert testId="todos-alert" message={loadError} />
        ) : (
          <form onSubmit={onSubmit} noValidate>
            <div>
              <label htmlFor="todos-field-title">Title</label>
              <input
                id="todos-field-title"
                data-testid="todos-field-title"
                type="text"
                value={title}
                aria-invalid={fieldErrors.title !== undefined ? "true" : undefined}
                onChange={(event) => setTitle(event.target.value)}
              />
              {fieldErrors.title !== undefined ? (
                <p id="todos-field-title-error" role="alert">
                  {fieldErrors.title}
                </p>
              ) : null}
            </div>

            <div>
              <input
                id="todos-field-completed"
                data-testid="todos-field-completed"
                type="checkbox"
                checked={completed}
                onChange={(event) => setCompleted(event.target.checked)}
              />
              <label htmlFor="todos-field-completed">Completed</label>
            </div>

            {formError !== null ? (
              <p data-testid="todos-form-error" role="alert">
                {formError}
              </p>
            ) : null}

            <button type="submit" data-testid="todos-submit" disabled={saving}>
              {editing ? "Save" : "Create"}
            </button>
          </form>
        )}
      </div>

      <p>
        <NavLink to="/ui/todos" navigate={navigate}>
          Back to list
        </NavLink>
      </p>
    </section>
  );
}
