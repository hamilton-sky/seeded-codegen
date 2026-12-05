import type { ReactNode } from "react";
import { motion } from "motion/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { AppShell } from "./components/app-shell.tsx";
import { Alert } from "./components/ui/alert.tsx";
import { PageFrame } from "./components/page.tsx";
import { queryClient } from "./lib/query-client.ts";
import { matchRoute, stripBase, useHref } from "./lib/router.tsx";
import { ThemeProvider } from "./lib/theme.tsx";
import { LocationDetailPage, LocationFormPage, LocationsListPage } from "./pages/locations.tsx";
import { WorkOrderDetailPage } from "./pages/work-order-detail.tsx";
import { WorkOrderFormPage } from "./pages/work-order-form.tsx";
import { WorkOrdersPage } from "./pages/work-orders.tsx";

type Render = (params: Record<string, string>) => ReactNode;

// The first resource's list is the home page, as the UI contract asks.
const ROUTES: Array<[string, Render]> = [
  ["/", () => <LocationsListPage />],
  ["/locations", () => <LocationsListPage />],
  ["/locations/new", () => <LocationFormPage />],
  ["/locations/:id", (p) => <LocationDetailPage id={p.id} />],
  ["/locations/:id/edit", (p) => <LocationFormPage id={p.id} />],
  ["/work-orders", () => <WorkOrdersPage />],
  ["/work-orders/new", () => <WorkOrderFormPage />],
  ["/work-orders/:id", (p) => <WorkOrderDetailPage id={p.id} />],
  ["/work-orders/:id/edit", (p) => <WorkOrderFormPage id={p.id} />],
];

function Routes() {
  const href = useHref();
  const path = stripBase(href);

  let content: ReactNode = (
    <PageFrame title="Not found">
      <Alert data-testid="app-alert">This page does not exist.</Alert>
    </PageFrame>
  );
  for (const [pattern, render] of ROUTES) {
    const params = matchRoute(pattern, path);
    if (params) {
      content = render(params);
      break;
    }
  }

  return (
    <motion.div
      key={path}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
    >
      {content}
    </motion.div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AppShell>
          <Routes />
        </AppShell>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
