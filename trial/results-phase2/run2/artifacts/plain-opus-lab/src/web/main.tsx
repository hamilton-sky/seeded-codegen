import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "panel-frame-ui/styles.css";
import { DashboardShell, ThemeControl, ThemeProvider } from "panel-frame-ui";
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { HandlingDetail, HandlingForm, HandlingsList } from "./handlings";
import { Link, useLocation } from "./lib";
import { SampleDetail, SampleForm, SamplesList } from "./samples";
import "./theme.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 },
    mutations: { retry: false },
  },
});

function NotFound() {
  return (
    <div className="app-stack">
      <h1>Page not found</h1>
      <Link to="/ui/samples">Go to the sample register</Link>
    </div>
  );
}

function Page({ path }: { path: string }) {
  const parts = path.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const [resource, id, extra] = parts;
  if (!resource) return <SamplesList />;
  if (resource === "samples") {
    if (!id) return <SamplesList />;
    if (id === "new" && !extra) return <SampleForm key="new" />;
    if (!extra) return <SampleDetail key={id} id={id} />;
    if (extra === "edit" && parts.length === 3) return <SampleForm key={`edit-${id}`} id={id} />;
  }
  if (resource === "handlings") {
    if (!id) return <HandlingsList />;
    if (id === "new" && !extra) return <HandlingForm />;
    if (!extra) return <HandlingDetail key={id} id={id} />;
  }
  return <NotFound />;
}

function App() {
  const { path } = useLocation();
  const section = path.startsWith("/ui/handlings") ? "handlings" : "samples";

  useEffect(() => {
    const button = document.querySelector(".pf-mobile-menu-button");
    if (button && !button.hasAttribute("data-testid")) button.setAttribute("data-testid", "nav-menu-button");
  });

  return (
    <DashboardShell
      brand={<span className="app-brand">Sample register</span>}
      navigation={
        <nav className="app-nav" aria-label="Main">
          <Link to="/ui/samples" data-testid="nav-samples" aria-current={section === "samples" ? "page" : undefined}>
            Samples
          </Link>
          <Link
            to="/ui/handlings"
            data-testid="nav-handlings"
            aria-current={section === "handlings" ? "page" : undefined}
          >
            Handling log
          </Link>
        </nav>
      }
      sidebarFooter={<ThemeControl />}
    >
      <Page path={path} />
    </DashboardShell>
  );
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ThemeProvider initialTheme="dark" persistence={{ type: "localStorage", key: "panel-frame-theme" }}>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </ThemeProvider>
    </StrictMode>,
  );
}
