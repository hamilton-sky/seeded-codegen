import type { ReactNode } from "react";
import { matchRoute, pathOf, useLocationPath } from "./lib/router.tsx";
import { Shell } from "./components/shell.tsx";
import { LocationsList, LocationDetail, LocationForm } from "./pages/locations.tsx";
import { WorkOrdersList } from "./pages/work-orders.tsx";
import { WorkOrderDetail } from "./pages/work-order-detail.tsx";
import { WorkOrderForm } from "./pages/work-order-form.tsx";

type Render = (params: Record<string, string>) => ReactNode;

// Order matters: "new" must be tried before ":id".
const routes: [string, Render][] = [
  ["/ui", () => <LocationsList />],
  ["/ui/locations", () => <LocationsList />],
  ["/ui/locations/new", () => <LocationForm />],
  ["/ui/locations/:id", (p) => <LocationDetail id={p.id!} />],
  ["/ui/locations/:id/edit", (p) => <LocationForm id={p.id!} />],
  ["/ui/work-orders", () => <WorkOrdersList />],
  ["/ui/work-orders/new", () => <WorkOrderForm />],
  ["/ui/work-orders/:id", (p) => <WorkOrderDetail id={p.id!} />],
  ["/ui/work-orders/:id/edit", (p) => <WorkOrderForm id={p.id!} />],
];

export function App() {
  const path = pathOf(useLocationPath());
  let page: ReactNode = <p className="text-muted">Page not found.</p>;
  for (const [pattern, render] of routes) {
    const params = matchRoute(pattern, path);
    if (params) {
      page = render(params);
      break;
    }
  }
  return <Shell>{page}</Shell>;
}
