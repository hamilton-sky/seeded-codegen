import { useEffect, useState, type ReactNode } from "react";
import { TodoDetail } from "./TodoDetail.tsx";
import { TodoForm } from "./TodoForm.tsx";
import { TodoList } from "./TodoList.tsx";
import { NavLink, type Navigate } from "./ui.tsx";

export type Route =
  | { name: "list" }
  | { name: "new" }
  | { name: "detail"; id: string }
  | { name: "edit"; id: string };

// Routes live under /ui: /ui, /ui/todos, /ui/todos/new, /ui/todos/<id>, /ui/todos/<id>/edit.
// Anything else falls back to the list.
export function parseRoute(pathname: string): Route {
  const segments = pathname.split("/").filter((segment) => segment !== "");
  if (segments[0] !== "ui" || segments[1] !== "todos") {
    return { name: "list" };
  }
  const rest = segments.slice(2);
  if (rest.length === 0) {
    return { name: "list" };
  }
  if (rest.length === 1 && rest[0] === "new") {
    return { name: "new" };
  }
  if (rest.length === 1) {
    return { name: "detail", id: decodeURIComponent(rest[0]) };
  }
  if (rest.length === 2 && rest[1] === "edit") {
    return { name: "edit", id: decodeURIComponent(rest[0]) };
  }
  return { name: "list" };
}

function useLocation(): [string, Navigate] {
  const [path, setPath] = useState(window.location.pathname);

  useEffect(() => {
    function onPopState() {
      setPath(window.location.pathname);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function navigate(to: string) {
    window.history.pushState(null, "", to);
    setPath(window.location.pathname);
  }

  return [path, navigate];
}

function renderRoute(route: Route, navigate: Navigate): ReactNode {
  switch (route.name) {
    case "list":
      return <TodoList navigate={navigate} />;
    case "new":
      return <TodoForm mode="new" navigate={navigate} />;
    case "detail":
      return <TodoDetail id={route.id} navigate={navigate} />;
    case "edit":
      return <TodoForm mode="edit" id={route.id} navigate={navigate} />;
  }
}

export function App() {
  const [path, navigate] = useLocation();
  return (
    <div>
      <nav>
        <NavLink to="/ui/todos" navigate={navigate}>
          Todos
        </NavLink>
      </nav>
      <main>{renderRoute(parseRoute(path), navigate)}</main>
    </div>
  );
}
