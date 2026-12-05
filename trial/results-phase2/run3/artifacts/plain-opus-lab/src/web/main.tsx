import "panel-frame-ui/styles.css";
import "./theme.css";

import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Alert, DashboardShell, ThemeControl, ThemeProvider } from "panel-frame-ui";
import { Link, useLocation } from "./lib";
import { SampleDetail, SampleForm, SampleList } from "./samples";
import { HandlingDetail, HandlingForm, HandlingList } from "./handlings";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 0 } },
});

function Page() {
  const { path } = useLocation();
  const parts = path.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const [resource, id, sub] = parts;
  if (!resource || resource === "samples") {
    if (!id) return <SampleList />;
    if (id === "new" && !sub) return <SampleForm />;
    if (!sub) return <SampleDetail id={id} />;
    if (sub === "edit") return <SampleForm id={id} />;
  }
  if (resource === "handlings") {
    if (!id) return <HandlingList />;
    if (id === "new" && !sub) return <HandlingForm />;
    if (!sub) return <HandlingDetail id={id} />;
  }
  return (
    <Alert tone="error" data-testid="samples-alert">
      Page not found
    </Alert>
  );
}

function NavLink({ to, testid, children }: { to: string; testid: string; children: string }) {
  const { path } = useLocation();
  const active = path === to || path.startsWith(to + "/") || (to === "/ui/samples" && (path === "/ui/" || path === "/ui"));
  return (
    <Link to={to} className="pf-sidebar-link" data-testid={testid} aria-current={active ? "page" : undefined}>
      {children}
    </Link>
  );
}

function App() {
  useEffect(() => {
    const button = document.querySelector(".pf-mobile-menu-button");
    button?.setAttribute("data-testid", "nav-menu-button");
  });
  return (
    <DashboardShell
      brand={<span className="app-brand">Sample register</span>}
      navigation={
        <nav className="pf-sidebar-group" aria-label="Main">
          <NavLink to="/ui/samples" testid="nav-samples">
            Samples
          </NavLink>
          <NavLink to="/ui/handlings" testid="nav-handlings">
            Handlings
          </NavLink>
        </nav>
      }
      toolbar={<ThemeControl />}
    >
      <Page />
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={{ type: "localStorage", key: "panel-frame-theme" }} initialTheme="dark">
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
