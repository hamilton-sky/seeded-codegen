import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { Alert, DashboardShell, ThemeControl, ThemeProvider } from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { queryClient } from "./api";
import { DetailPage } from "./DetailPage";
import { FormPage } from "./FormPage";
import { ListPage } from "./ListPage";
import { Link, useLocation } from "./router";
import { resources, type ResourcePath } from "./resources";

const ORDER: ResourcePath[] = ["courses", "students", "enrolments"];

function isResource(value: string | undefined): value is ResourcePath {
  return value !== undefined && (ORDER as string[]).includes(value);
}

function Page({ pathname }: { pathname: string }) {
  const parts = pathname
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter(Boolean)
    .map(decodeURIComponent);
  if (parts.length === 0) return <ListPage path="courses" />;
  const [path, id, extra] = parts;
  if (!isResource(path) || parts.length > 3) {
    return <Alert tone="error">This page does not exist.</Alert>;
  }
  if (id === undefined) return <ListPage path={path} />;
  if (id === "new" && extra === undefined) return <FormPage path={path} />;
  if (extra === undefined) return <DetailPage path={path} id={id} />;
  if (extra === "edit" && resources[path].editable) return <FormPage path={path} id={id} />;
  return <Alert tone="error">This page does not exist.</Alert>;
}

function App() {
  const { pathname } = useLocation();
  const current = pathname.replace(/^\/ui\/?/, "").split("/")[0] || "courses";
  return (
    <DashboardShell
      brand={<span className="app-brand">Registry office</span>}
      navigation={
        <div className="pf-sidebar-group">
          {ORDER.map((path) => (
            <Link
              key={path}
              className="pf-sidebar-link"
              href={`/ui/${path}`}
              aria-current={current === path ? "page" : undefined}
            >
              {resources[path].title}
            </Link>
          ))}
        </div>
      }
      toolbar={<ThemeControl />}
    >
      <Page key={pathname} pathname={pathname} />
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={{ type: "localStorage", key: "panel-frame-theme" }}>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
