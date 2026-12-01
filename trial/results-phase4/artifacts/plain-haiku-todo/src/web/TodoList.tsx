import { useEffect, useState } from "react";
import type { Todo } from "../shared/todo.ts";
import { request } from "./api.ts";
import { Alert, NavLink, yesNo, type Navigate } from "./ui.tsx";

interface ListState {
  loading: boolean;
  todos: Todo[];
  error: string | null;
}

export function TodoList({ navigate }: { navigate: Navigate }) {
  const [state, setState] = useState<ListState>({ loading: true, todos: [], error: null });

  useEffect(() => {
    let active = true;
    request<Todo[]>("GET", "").then((result) => {
      if (!active) {
        return;
      }
      setState(
        result.ok
          ? { loading: false, todos: result.data, error: null }
          : { loading: false, todos: [], error: result.error },
      );
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section>
      <header>
        <h1>Todos</h1>
        <button type="button" data-testid="todos-new" onClick={() => navigate("/ui/todos/new")}>
          New
        </button>
      </header>

      {state.loading ? (
        <div aria-busy="true">Loading…</div>
      ) : state.error !== null ? (
        <Alert testId="todos-alert" message={state.error} />
      ) : state.todos.length === 0 ? (
        <p data-testid="todos-empty">No todos yet.</p>
      ) : (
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
                  <NavLink to={`/ui/todos/${todo.id}`} navigate={navigate}>
                    {todo.title}
                  </NavLink>
                </td>
                <td>{yesNo(todo.completed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
