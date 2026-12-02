import { useState } from "react";
import { orderLineCreateSchema } from "../../shared/order-line.ts";
import type { Order, OrderLine, Product } from "../../shared/types.ts";
import { Alert, ConfirmDialog, DefinitionList } from "../components.tsx";
import { ResourceForm, type FieldDef } from "../ResourceForm.tsx";
import { api } from "../api.ts";
import { messageOf, useLoad } from "../load.ts";
import { useRouter } from "../router.tsx";

export function OrderLineNew({ presetOrderId }: { presetOrderId: string }) {
  const [state] = useLoad(async () => {
    const [orders, products] = await Promise.all([api<Order[]>("GET", "orders"), api<Product[]>("GET", "products")]);
    return { orders, products };
  }, []);

  if (state.loading) {
    return (
      <section aria-busy="true">
        <h1>New order line</h1>
        <p>Loading…</p>
      </section>
    );
  }
  if (state.error || !state.data) {
    return <Alert testid="order-lines-alert">{state.error ?? "could not load the form"}</Alert>;
  }

  const { orders, products } = state.data;
  const fields: FieldDef[] = [
    {
      name: "orderId",
      label: "Order",
      kind: "select",
      options: orders.map((order) => ({ value: order.id, label: order.customer })),
    },
    {
      name: "productId",
      label: "Product",
      kind: "select",
      options: products.map((product) => ({ value: product.id, label: product.name })),
    },
    { name: "quantity", label: "Quantity", kind: "number" },
  ];

  return (
    <section>
      <h1>New order line</h1>
      <ResourceForm
        path="order-lines"
        fields={fields}
        schema={orderLineCreateSchema}
        initial={{ orderId: presetOrderId, productId: "", quantity: "" }}
        submitLabel="Create"
        send={async (payload) => {
          const line = await api<OrderLine>("POST", "order-lines", payload);
          return `/ui/order-lines/${line.id}`;
        }}
      />
    </section>
  );
}

export function OrderLineDetail({ id }: { id: string }) {
  const { navigate } = useRouter();
  const [state] = useLoad(async () => {
    const line = await api<OrderLine>("GET", `order-lines/${id}`);
    const [order, product] = await Promise.all([
      api<Order>("GET", `orders/${line.orderId}`),
      api<Product>("GET", `products/${line.productId}`),
    ]);
    return { line, order, product };
  }, [id]);
  const [actionError, setActionError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const loaded = state.data;
  const message = state.error ?? actionError;

  async function remove() {
    setDeleting(true);
    setActionError(undefined);
    try {
      await api("DELETE", `order-lines/${id}`);
      navigate("/ui/");
    } catch (err) {
      setActionError(messageOf(err));
      setConfirming(false);
      setDeleting(false);
    }
  }

  return (
    <section aria-busy={state.loading || undefined}>
      <h1>Order line</h1>
      {message && <Alert testid="order-lines-alert">{message}</Alert>}
      {loaded && (
        <>
          <DefinitionList
            testid="order-lines-detail"
            rows={[
              ["Id", loaded.line.id],
              ["Order", loaded.order.customer],
              ["Product", loaded.product.name],
              ["Quantity", String(loaded.line.quantity)],
            ]}
          />
          <div className="actions">
            <button type="button" data-testid="order-lines-delete" onClick={() => setConfirming(true)}>
              Delete
            </button>
          </div>
          {confirming && (
            <ConfirmDialog
              message="Delete this order line?"
              confirmTestId="order-lines-confirm-delete"
              busy={deleting}
              onConfirm={remove}
              onCancel={() => setConfirming(false)}
            />
          )}
        </>
      )}
    </section>
  );
}
