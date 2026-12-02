import { useEffect, useState, type ReactNode } from "react";
import { Alert, Link } from "./ui.tsx";
import { ProjectDetail, ProjectNew, ProjectsList } from "./projects.tsx";
import { TaskDetail, TaskEdit, TaskNew, TasksList } from "./tasks.tsx";

// Routes: /ui/projects[/new|/<id>], /ui/tasks[/new|/<id>|/<id>/edit]; /ui/ shows projects.
function pageFor(segments: string[]): ReactNode {
  const [area, id, action] = segments;
  if (!area || area === "projects") {
    if (!id) return <ProjectsList />;
    if (id === "new") return <ProjectNew />;
    return <ProjectDetail id={id} />;
  }
  if (area === "tasks") {
    if (!id) return <TasksList />;
    if (id === "new") return <TaskNew />;
    if (action === "edit") return <TaskEdit id={id} />;
    return <TaskDetail id={id} />;
  }
  return <Alert testid="app-alert" message="Page not found" />;
}

export function App() {
  const [path, setPath] = useState(window.location.pathname);

  useEffect(() => {
    const onChange = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onChange);
    return () => window.removeEventListener("popstate", onChange);
  }, []);

  const segments = path.replace(/^\/ui\/?/, "").split("/").filter(Boolean);

  return (
    <div className="app">
      <header className="topbar">
        <strong>Task tracker</strong>
        <nav>
          <Link to="/ui/projects">Projects</Link>
          <Link to="/ui/tasks">Tasks</Link>
        </nav>
      </header>
      <main key={path}>{pageFor(segments)}</main>
    </div>
  );
}
