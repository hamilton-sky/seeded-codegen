import type { ReactNode } from 'react';
import { useRoute } from './lib/router.tsx';
import { Shell } from './components/shell.tsx';
import { WorkOrdersList } from './pages/work-orders/list.tsx';
import { NewWorkOrder, EditWorkOrder } from './pages/work-orders/form.tsx';
import { WorkOrderDetail } from './pages/work-orders/detail.tsx';
import { LocationsList } from './pages/locations/list.tsx';
import { NewLocation, EditLocation } from './pages/locations/form.tsx';
import { LocationDetail } from './pages/locations/detail.tsx';

// Routes under /ui. "/ui/" shows the work orders list, the first resource.
function pageFor(rest: string[]): ReactNode {
  const [resource = 'work-orders', id, action] = rest;

  if (resource === 'work-orders') {
    if (!id) return <WorkOrdersList />;
    if (id === 'new') return <NewWorkOrder />;
    if (action === undefined) return <WorkOrderDetail key={id} id={id} />;
    if (action === 'edit') return <EditWorkOrder key={id} id={id} />;
  }

  if (resource === 'locations') {
    if (!id) return <LocationsList />;
    if (id === 'new') return <NewLocation />;
    if (action === undefined) return <LocationDetail key={id} id={id} />;
    if (action === 'edit') return <EditLocation key={id} id={id} />;
  }

  return <p className="text-muted-foreground">Page not found.</p>;
}

export function App() {
  const route = useRoute();
  const parts = route.pathname.split('/').filter(Boolean);
  const rest = parts[0] === 'ui' ? parts.slice(1) : parts;
  return <Shell>{pageFor(rest)}</Shell>;
}
