import { useEffect, useState } from "react";
import type { Todo } from "../../shared/todo.ts";
import { request } from "../api.ts";
import { yesNo } from "../format.ts";
import { Link, navigate } from "../router.tsx";

export function TodoDetailPage({ id }: { id: string }) {
  const [todo, setTodo] = useState<Todo | null>(null);
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    request<Todo>("GET", `/todos/${encodeURIComponent(id)}`).then((result) => {
      if (!active) return;
      setLoading(false);
      if (result.ok) {
        setTodo(result.data);
        setAlert(null);
      } else {
        setTodo(null);
        setAlert(result.error);
      }
    });
    return () => {
      active = false;
    };
  }, [id]);

  async function remove() {
    const result = await request<void>("DELETE", `/todos/${encodeURIComponent(id)}`);
    if (result.ok) {
      navigate("/ui/todos");
      return;
    }
    setConfirming(false);
    setAlert(result.error);
  }

  return (
    <main className="page">
      <h1>Todo</h1>

      {alert ? (
        <div role="alert" data-testid="todos-alert" className="alert">
          {alert}
        </div>
      ) : null}

      {loading ? <div aria-busy="true" className="loading">Loading…</div> : null}

      {!loading && todo ? (
        <>
          <dl data-testid="todos-detail">
            <dt>Id</dt>
            <dd>{todo.id}</dd>
            <dt>Title</dt>
            <dd>{todo.title}</dd>
            <dt>Completed</dt>
            <dd>{yesNo(todo.completed)}</dd>
          </dl>
          <div className="actions">
            <button
              type="button"
              data-testid="todos-edit"
              onClick={() => navigate(`/ui/todos/${encodeURIComponent(todo.id)}/edit`)}
            >
              Edit
            </button>
            <button type="button" data-testid="todos-delete" onClick={() => setConfirming(true)}>
              Delete
            </button>
          </div>
        </>
      ) : null}

      {confirming ? (
        <dialog open aria-labelledby="todos-delete-title" className="confirm">
          <h2 id="todos-delete-title">Delete this todo?</h2>
          <p>It will be gone for good.</p>
          <div className="actions">
            <button type="button" data-testid="todos-confirm-delete" onClick={remove}>
              Delete
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </dialog>
      ) : null}

      <p>
        <Link to="/ui/todos">Back to todos</Link>
      </p>
    </main>
  );
}
