import { useEffect, useState } from "react";
import type { Todo } from "../../shared/todo.ts";
import { request } from "../api.ts";
import { yesNo } from "../format.ts";
import { Link, navigate } from "../router.tsx";

type ListState =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "ready"; todos: Todo[] };

export function TodoListPage() {
  const [state, setState] = useState<ListState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    request<Todo[]>("GET", "/todos").then((result) => {
      if (!active) return;
      setState(
        result.ok
          ? { status: "ready", todos: result.data }
          : { status: "error", error: result.error },
      );
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="page">
      <header className="page-header">
        <h1>Todos</h1>
        <button type="button" data-testid="todos-new" onClick={() => navigate("/ui/todos/new")}>
          New
        </button>
      </header>

      {state.status === "loading" ? <div aria-busy="true" className="loading">Loading…</div> : null}

      {state.status === "error" ? (
        <div role="alert" data-testid="todos-alert" className="alert">
          {state.error}
        </div>
      ) : null}

      {state.status === "ready" && state.todos.length === 0 ? (
        <p data-testid="todos-empty">No todos yet.</p>
      ) : null}

      {state.status === "ready" && state.todos.length > 0 ? (
        <table data-testid="todos-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Completed</th>
            </tr>
          </thead>
          <tbody>
            {state.todos.map((todo) => (
              <tr key={todo.id} data-testid={`todos-row-${todo.id}`}>
                <td>
                  <Link to={`/ui/todos/${encodeURIComponent(todo.id)}`}>{todo.title}</Link>
                </td>
                <td>{yesNo(todo.completed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </main>
  );
}
