import "panel-frame-ui/styles.css";
import "./theme.css";

import { QueryClientProvider } from "@tanstack/react-query";
import { Alert, DashboardShell, ThemeControl, ThemeProvider } from "panel-frame-ui";
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { queryClient } from "./api";
import { HandlingDetail, HandlingForm, HandlingsList } from "./handlings";
import { Link, useLocation } from "./router";
import { SampleDetail, SampleForm, SamplesList } from "./samples";

function Page({ path }: { path: string }) {
  const parts = path.split("/").filter(Boolean);
  const [resource, id, sub] = parts;
  if (parts.length === 0) return <SamplesList />;
  if (resource === "samples") {
    if (!id) return <SamplesList />;
    if (id === "new" && !sub) return <SampleForm />;
    if (!sub) return <SampleDetail id={id} />;
    if (sub === "edit" && parts.length === 3) return <SampleForm id={id} />;
  }
  if (resource === "handlings") {
    if (!id) return <HandlingsList />;
    if (id === "new" && !sub) return <HandlingForm />;
    if (!sub) return <HandlingDetail id={id} />;
  }
  return (
    <Alert tone="error" role="alert" data-testid={`${resource ?? "samples"}-alert`}>
      This page does not exist.
    </Alert>
  );
}

function App() {
  const { path } = useLocation();
  const section = path.startsWith("/handlings") ? "handlings" : "samples";

  useEffect(() => {
    document.querySelector(".pf-mobile-menu-button")?.setAttribute("data-testid", "nav-menu-button");
  });

  return (
    <DashboardShell
      brand={<strong>Sample register</strong>}
      navigation={
        <nav className="app-nav" aria-label="Main">
          <Link to="/samples" data-testid="nav-samples" aria-current={section === "samples" ? "page" : undefined}>
            Samples
          </Link>
          <Link
            to="/handlings"
            data-testid="nav-handlings"
            aria-current={section === "handlings" ? "page" : undefined}
          >
            Handling log
          </Link>
        </nav>
      }
      toolbar={<ThemeControl label="Theme" />}
    >
      <Page key={path} path={path} />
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
