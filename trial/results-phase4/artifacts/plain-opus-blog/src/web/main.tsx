import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "panel-frame-ui/styles.css";
import "./app.css";
import { DashboardShell, ThemeControl, ThemeProvider, type ThemePersistence } from "panel-frame-ui";
import { BASE, Link, useLocation } from "./lib.tsx";
import { AuthorDetail, AuthorNew, AuthorsList } from "./authors.tsx";
import { PostDetail, PostEdit, PostNew, PostsList } from "./posts.tsx";
import { ErrorAlert } from "./components.tsx";

const themePersistence: ThemePersistence = { type: "localStorage", key: "panel-frame-theme" };

function Routes() {
  const { pathname } = useLocation();
  const parts = pathname
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter(Boolean)
    .map(decodeURIComponent);
  const [resource, id, sub] = parts;

  if (!resource) return <AuthorsList />;
  if (resource === "authors") {
    if (!id) return <AuthorsList />;
    if (id === "new" && !sub) return <AuthorNew />;
    if (!sub) return <AuthorDetail key={id} id={id} />;
  }
  if (resource === "posts") {
    if (!id) return <PostsList />;
    if (id === "new" && !sub) return <PostNew />;
    if (!sub) return <PostDetail key={id} id={id} />;
    if (sub === "edit" && parts.length === 3) return <PostEdit key={id} id={id} />;
  }
  return <ErrorAlert path={resource} message="Page not found" />;
}

function App() {
  const { pathname } = useLocation();
  const section = pathname.startsWith(`${BASE}/posts`) ? "posts" : "authors";
  return (
    <DashboardShell
      brand={<span className="pf-brand">Blog</span>}
      navigation={
        <div className="pf-sidebar-group">
          <span className="pf-sidebar-group-label">Content</span>
          <Link className="pf-sidebar-link" to={`${BASE}/authors`} current={section === "authors"}>
            Authors
          </Link>
          <Link className="pf-sidebar-link" to={`${BASE}/posts`} current={section === "posts"}>
            Posts
          </Link>
        </div>
      }
      toolbar={<ThemeControl />}
    >
      <Routes />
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
