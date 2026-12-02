import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Alert, DashboardShell, ThemeControl, ThemeProvider, type ThemePersistence } from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { AuthorDetail, AuthorNew, AuthorsList } from "./authors.tsx";
import { PostDetail, PostForm, PostsList } from "./posts.tsx";
import { Link, useLocation, type Location } from "./router.tsx";

const themePersistence: ThemePersistence = { type: "localStorage", key: "panel-frame-theme" };

function route({ path, search }: Location) {
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const [resource, id, extra] = parts;
  if (parts.length === 0 || (resource === "authors" && parts.length === 1)) return <AuthorsList />;
  if (resource === "authors" && id === "new" && !extra) return <AuthorNew />;
  if (resource === "authors" && id && !extra) return <AuthorDetail key={id} id={id} />;
  if (resource === "posts" && !id) return <PostsList search={search} />;
  if (resource === "posts" && id === "new" && !extra) return <PostForm key="new" />;
  if (resource === "posts" && id && !extra) return <PostDetail key={id} id={id} />;
  if (resource === "posts" && id && extra === "edit" && parts.length === 3) return <PostForm key={`edit-${id}`} id={id} />;
  return <Alert tone="error">Page not found</Alert>;
}

function App() {
  const location = useLocation();
  const section = location.path.startsWith("/posts") ? "posts" : "authors";
  return (
    <DashboardShell
      brand={<span className="pf-brand">Blog</span>}
      navigation={
        <>
          <Link className="pf-sidebar-link" to="/authors" aria-current={section === "authors" ? "page" : undefined}>
            Authors
          </Link>
          <Link className="pf-sidebar-link" to="/posts" aria-current={section === "posts" ? "page" : undefined}>
            Posts
          </Link>
        </>
      }
      toolbar={<ThemeControl />}
    >
      {route(location)}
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
