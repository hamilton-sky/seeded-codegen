import { useState } from "react";
import { orderCreateSchema } from "../../shared/order.ts";
import type { Order, OrderLine, Product } from "../../shared/types.ts";
import { Alert, DefinitionList } from "../components.tsx";
import { ResourceForm } from "../ResourceForm.tsx";
import { api } from "../api.ts";
import { messageOf, useLoad } from "../load.ts";
import { Link, useRouter } from "../router.tsx";

export function OrderList() {
  const { navigate } = useRouter();
  const [state] = useLoad(() => api<Order[]>("GET", "orders"), []);

  return (
    <section aria-busy={state.loading || undefined}>
      <div className="page-header">
        <h1>Orders</h1>
        <button type="button" data-testid="orders-new" onClick={() => navigate("/ui/orders/new")}>
          New
        </button>
      </div>
      {state.loading ? (
        <p>Loading…</p>
      ) : state.error ? (
        <Alert testid="orders-alert">{state.error}</Alert>
      ) : !state.data || state.data.length === 0 ? (
        <p data-testid="orders-empty">No orders yet.</p>
      ) : (
        <table data-testid="orders-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Status</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {state.data.map((order) => (
              <tr key={order.id} data-testid={`orders-row-${order.id}`}>
                <td>
                  <Link to={`/ui/orders/${order.id}`}>{order.customer}</Link>
                </td>
                <td>{order.status}</td>
                <td>{order.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function OrderNew() {
  return (
    <section>
      <h1>New order</h1>
      <ResourceForm
        path="orders"
        fields={[{ name: "customer", label: "Customer", kind: "text" }]}
        schema={orderCreateSchema}
        initial={{ customer: "" }}
        submitLabel="Create"
        send={async (payload) => {
          const order = await api<Order>("POST", "orders", payload);
          return `/ui/orders/${order.id}`;
        }}
      />
    </section>
  );
}

export function OrderDetail({ id }: { id: string }) {
  const [state, setState] = useLoad(() => api<Order>("GET", `orders/${id}`), [id]);
  const [actionError, setActionError] = useState<string>();
  const [busy, setBusy] = useState<"place" | "cancel">();
  const order = state.data;
  const message = state.error ?? actionError;

  async function act(action: "place" | "cancel") {
    setBusy(action);
    setActionError(undefined);
    try {
      const updated = await api<Order>("POST", `orders/${id}/${action}`);
      setState({ loading: false, data: updated });
    } catch (err) {
      setActionError(messageOf(err));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section aria-busy={state.loading || undefined}>
      <h1>Order</h1>
      {message && <Alert testid="orders-alert">{message}</Alert>}
      {order && (
        <>
          <DefinitionList
            testid="orders-detail"
            rows={[
              ["Id", order.id],
              ["Customer", order.customer],
              ["Status", order.status],
              ["Total", String(order.total)],
            ]}
          />
          <div className="actions">
            <button type="button" data-testid="orders-action-place" disabled={busy !== undefined} onClick={() => act("place")}>
              Place
            </button>
            <button type="button" data-testid="orders-action-cancel" disabled={busy !== undefined} onClick={() => act("cancel")}>
              Cancel
            </button>
          </div>
          <OrderLinesTable orderId={id} status={order.status} />
        </>
      )}
    </section>
  );
}

// The lines of one order, on the order's detail page.
function OrderLinesTable({ orderId, status }: { orderId: string; status: string }) {
  const [state] = useLoad(async () => {
    const [lines, products] = await Promise.all([
      api<OrderLine[]>("GET", `orders/${orderId}/order-lines`),
      api<Product[]>("GET", "products"),
    ]);
    return { lines, names: new Map(products.map((product) => [product.id, product.name] as const)) };
  }, [orderId, status]);

  const lines = state.data?.lines ?? [];
  const names = state.data?.names;

  return (
    <section aria-busy={state.loading || undefined}>
      <div className="page-header">
        <h2>Lines</h2>
        <Link to={`/ui/order-lines/new?orderId=${orderId}`}>Add line</Link>
      </div>
      {state.loading ? (
        <p>Loading…</p>
      ) : state.error ? (
        <Alert testid="order-lines-alert">{state.error}</Alert>
      ) : lines.length === 0 ? (
        <p data-testid="order-lines-empty">No lines yet.</p>
      ) : (
        <table data-testid="order-lines-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>Quantity</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id} data-testid={`order-lines-row-${line.id}`}>
                <td>
                  <Link to={`/ui/order-lines/${line.id}`}>{names?.get(line.productId) ?? line.productId}</Link>
                </td>
                <td>{line.quantity}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
