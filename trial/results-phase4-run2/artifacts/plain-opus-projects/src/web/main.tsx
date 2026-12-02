import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DashboardShell, PageHeader, ThemeControl, ThemeProvider } from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { ProjectDetail, ProjectList, ProjectNew } from "./projects.tsx";
import { TaskDetail, TaskEdit, TaskList, TaskNew } from "./tasks.tsx";
import { Link, useLocation } from "./router.tsx";
import { ErrorAlert } from "./components.tsx";

const themePersistence = { type: "localStorage", key: "panel-frame-theme" } as const;

function Page({ path }: { path: string }) {
  const parts = path.split("/").filter(Boolean);
  const [resource, id, sub] = parts;
  if (parts.length === 0) return <ProjectList />;
  if (resource === "projects") {
    if (parts.length === 1) return <ProjectList />;
    if (parts.length === 2 && id === "new") return <ProjectNew />;
    if (parts.length === 2) return <ProjectDetail key={id} id={id} />;
  }
  if (resource === "tasks") {
    if (parts.length === 1) return <TaskList />;
    if (parts.length === 2 && id === "new") return <TaskNew />;
    if (parts.length === 2) return <TaskDetail key={id} id={id} />;
    if (parts.length === 3 && sub === "edit") return <TaskEdit key={id} id={id} />;
  }
  const testId = resource === "tasks" ? "tasks-alert" : "projects-alert";
  return (
    <div className="app-stack">
      <PageHeader title="Not found" />
      <ErrorAlert testId={testId} message={`There is no page at ${path}`} />
    </div>
  );
}

function App() {
  const { path } = useLocation();
  const section = path.startsWith("/tasks") ? "tasks" : "projects";
  return (
    <DashboardShell
      brand={<span className="pf-brand">Task tracker</span>}
      navigation={
        <div className="pf-sidebar-group">
          <Link className="pf-sidebar-link" to="/projects" aria-current={section === "projects" ? "page" : undefined}>
            Projects
          </Link>
          <Link className="pf-sidebar-link" to="/tasks" aria-current={section === "tasks" ? "page" : undefined}>
            Tasks
          </Link>
        </div>
      }
      toolbar={<ThemeControl />}
    >
      <Page key={path} path={path} />
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={themePersistence}>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
