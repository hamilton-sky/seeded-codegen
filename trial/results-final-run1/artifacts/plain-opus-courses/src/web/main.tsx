import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  Alert,
  DashboardShell,
  MotionProvider,
  PageHeader,
  ThemeControl,
  ThemeProvider,
} from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { queryClient } from "./api";
import { DetailPage } from "./DetailPage";
import { FormPage } from "./FormPage";
import { ListPage } from "./ListPage";
import { resources, type ResourcePath } from "./resources";
import { Link, useLocation } from "./router";

const ORDER: ResourcePath[] = ["courses", "students", "enrolments"];

function isResource(name: string | undefined): name is ResourcePath {
  return name !== undefined && (ORDER as string[]).includes(name);
}

function Routes() {
  const { path } = useLocation();
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return <ListPage key="courses" def={resources.courses} />;
  const [name, id, extra] = parts;
  if (!isResource(name) || parts.length > 3) return <NotFound />;
  const def = resources[name];
  if (id === undefined) return <ListPage key={name} def={def} />;
  if (id === "new" && extra === undefined) return <FormPage key={`${name}-new`} def={def} />;
  if (extra === undefined) return <DetailPage key={`${name}-${id}`} def={def} id={id} />;
  if (extra === "edit" && def.editable) {
    return <FormPage key={`${name}-${id}-edit`} def={def} id={id} />;
  }
  return <NotFound />;
}

function NotFound() {
  return (
    <div className="app-page">
      <PageHeader title="Not found" />
      <Alert tone="warning">There is no page here.</Alert>
    </div>
  );
}

function Navigation() {
  const { path } = useLocation();
  const current = path.split("/").filter(Boolean)[0] ?? "courses";
  return (
    <div className="pf-sidebar-group">
      <span className="pf-sidebar-group-label">Registry</span>
      {ORDER.map((name) => (
        <Link
          key={name}
          to={`/${name}`}
          className="pf-sidebar-link"
          aria-current={current === name ? "page" : undefined}
        >
          {resources[name].title}
        </Link>
      ))}
    </div>
  );
}

function App() {
  return (
    <DashboardShell
      brand={<span className="app-brand">Registrar</span>}
      navigation={<Navigation />}
      toolbar={<ThemeControl />}
    >
      <Routes />
    </DashboardShell>
  );
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ThemeProvider persistence={{ type: "localStorage", key: "panel-frame-theme" }}>
        <MotionProvider level="none">
          <QueryClientProvider client={queryClient}>
            <App />
          </QueryClientProvider>
        </MotionProvider>
      </ThemeProvider>
    </StrictMode>,
  );
}
