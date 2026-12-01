import { useEffect, useState } from "react";
import type { Todo } from "../shared/todo.ts";
import { request } from "./api.ts";
import { Alert, NavLink, yesNo, type Navigate } from "./ui.tsx";

interface DetailState {
  loading: boolean;
  todo?: Todo;
  error?: string;
}

export function TodoDetail({ id, navigate }: { id: string; navigate: Navigate }) {
  const [state, setState] = useState<DetailState>({ loading: true });
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    request<Todo>("GET", `/${id}`).then((result) => {
      if (!active) {
        return;
      }
      setState(result.ok ? { loading: false, todo: result.data } : { loading: false, error: result.error });
    });
    return () => {
      active = false;
    };
  }, [id]);

  async function remove() {
    setDeleting(true);
    const result = await request<unknown>("DELETE", `/${id}`);
    setDeleting(false);
    if (!result.ok) {
      setConfirming(false);
      setActionError(result.error);
      return;
    }
    navigate("/ui/todos");
  }

  const message = state.error ?? actionError;
  const todo = state.todo;

  return (
    <section>
      <div aria-busy={state.loading ? "true" : undefined}>{state.loading ? "Loading…" : null}</div>

      {message !== undefined && message !== null ? <Alert testId="todos-alert" message={message} /> : null}

      {todo !== undefined ? (
        <>
          <dl data-testid="todos-detail">
            <dt>Id</dt>
            <dd>{todo.id}</dd>
            <dt>Title</dt>
            <dd>{todo.title}</dd>
            <dt>Completed</dt>
            <dd>{yesNo(todo.completed)}</dd>
          </dl>

          <div>
            <button type="button" data-testid="todos-edit" onClick={() => navigate(`/ui/todos/${todo.id}/edit`)}>
              Edit
            </button>{" "}
            <button type="button" data-testid="todos-delete" onClick={() => setConfirming(true)}>
              Delete
            </button>
          </div>
        </>
      ) : null}

      {confirming ? (
        <dialog open aria-labelledby="todos-delete-heading">
          <h2 id="todos-delete-heading">Delete this todo?</h2>
          <p>It will be gone for good.</p>
          <button type="button" data-testid="todos-confirm-delete" disabled={deleting} onClick={remove}>
            Delete
          </button>{" "}
          <button type="button" onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </dialog>
      ) : null}

      <p>
        <NavLink to="/ui/todos" navigate={navigate}>
          Back to list
        </NavLink>
      </p>
    </section>
  );
}
