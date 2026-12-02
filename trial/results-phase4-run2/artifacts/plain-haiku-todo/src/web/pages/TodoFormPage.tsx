import { useEffect, useState, type FormEvent } from "react";
import { createTodoSchema, replaceTodoSchema, type Todo } from "../../shared/todo.ts";
import { request } from "../api.ts";
import { Link, navigate } from "../router.tsx";

type Props = { mode: "create" } | { mode: "edit"; id: string };

interface FieldErrors {
  title?: string;
}

export function TodoFormPage(props: Props) {
  const editId = props.mode === "edit" ? props.id : null;
  const [loading, setLoading] = useState(editId !== null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [completed, setCompleted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (editId === null) return;
    let active = true;
    setLoading(true);
    request<Todo>("GET", `/todos/${encodeURIComponent(editId)}`).then((result) => {
      if (!active) return;
      setLoading(false);
      if (result.ok) {
        setTitle(result.data.title);
        setCompleted(result.data.completed);
        setLoadError(null);
      } else {
        setLoadError(result.error);
      }
    });
    return () => {
      active = false;
    };
  }, [editId]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = { title, completed };
    const parsed =
      editId === null
        ? createTodoSchema.safeParse(payload)
        : replaceTodoSchema.safeParse(payload);

    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "title" && !errors.title) {
          errors.title = issue.message;
        }
      }
      setFieldErrors(errors);
      setFormError(null);
      return;
    }

    setFieldErrors({});
    setFormError(null);
    setSubmitting(true);
    const result =
      editId === null
        ? await request<Todo>("POST", "/todos", parsed.data)
        : await request<Todo>("PUT", `/todos/${encodeURIComponent(editId)}`, parsed.data);
    setSubmitting(false);

    if (result.ok) {
      navigate(`/ui/todos/${encodeURIComponent(result.data.id)}`);
    } else {
      setFormError(result.error);
    }
  }

  const isEdit = editId !== null;

  return (
    <main className="page">
      <h1>{isEdit ? "Edit todo" : "New todo"}</h1>

      {loadError ? (
        <div role="alert" data-testid="todos-alert" className="alert">
          {loadError}
        </div>
      ) : null}

      {loading ? <div aria-busy="true" className="loading">Loading…</div> : null}

      {!loading && !loadError ? (
        <form data-testid="todos-form" onSubmit={onSubmit} noValidate>
          {formError ? (
            <div role="alert" data-testid="todos-form-error" className="alert">
              {formError}
            </div>
          ) : null}

          <div className="field">
            <label htmlFor="todos-field-title">Title</label>
            <input
              id="todos-field-title"
              data-testid="todos-field-title"
              type="text"
              value={title}
              aria-invalid={fieldErrors.title ? "true" : "false"}
              onChange={(event) => setTitle(event.target.value)}
            />
            {fieldErrors.title ? (
              <div id="todos-field-title-error" className="field-error">
                {fieldErrors.title}
              </div>
            ) : null}
          </div>

          <div className="field checkbox-field">
            <input
              id="todos-field-completed"
              data-testid="todos-field-completed"
              type="checkbox"
              checked={completed}
              onChange={(event) => setCompleted(event.target.checked)}
            />
            <label htmlFor="todos-field-completed">Completed</label>
          </div>

          <div className="actions">
            <button type="submit" data-testid="todos-submit" disabled={submitting}>
              {isEdit ? "Save" : "Create"}
            </button>
            <Link to={editId === null ? "/ui/todos" : `/ui/todos/${encodeURIComponent(editId)}`}>
              Cancel
            </Link>
          </div>
        </form>
      ) : null}
    </main>
  );
}
