import { useState, type FormEvent } from "react";
import { Badge, Button, Card, DescriptionList, Form, PageHeader, TextField } from "panel-frame-ui";
import { orderCreateSchema, type Order, type OrderStatus } from "../../shared/orders.ts";
import type { OrderLine } from "../../shared/order-lines.ts";
import type { Product } from "../../shared/products.ts";
import { fieldErrors } from "../../shared/errors.ts";
import { api, errorMessage } from "../api.ts";
import { ButtonLink, DataTable, Empty, ErrorAlert, Link, Loading, useResource } from "../components.tsx";
import { useNavigate } from "../router.tsx";

const PATH = "orders";

const statusTone: Record<OrderStatus, "neutral" | "success" | "danger"> = {
  draft: "neutral",
  placed: "success",
  cancelled: "danger",
};

function Status({ status }: { status: OrderStatus }) {
  return <Badge tone={statusTone[status]}>{status}</Badge>;
}

export function OrdersList() {
  const { data, error, loading } = useResource<Order[]>("/orders");
  return (
    <>
      <PageHeader
        title="Orders"
        description="Draft orders collect lines; placing one takes its products out of stock."
        actions={
          <ButtonLink to="/orders/new" testId="orders-new" variant="primary">
            New
          </ButtonLink>
        }
      />
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorAlert path={PATH} message={error} />
      ) : !data || data.length === 0 ? (
        <Empty path={PATH} title="No orders yet" />
      ) : (
        <Card>
          <DataTable
            path={PATH}
            caption="Orders"
            rows={data}
            columns={[
              { header: "Customer", cell: (o) => <Link to={`/orders/${o.id}`}>{o.customer}</Link> },
              { header: "Status", cell: (o) => <Status status={o.status} /> },
              { header: "Total", cell: (o) => String(o.total), align: "end" },
            ]}
          />
        </Card>
      )}
    </>
  );
}

export function OrderDetail({ id }: { id: string }) {
  const order = useResource<Order>(`/orders/${encodeURIComponent(id)}`);
  const lines = useResource<OrderLine[]>(`/orders/${encodeURIComponent(id)}/order-lines`);
  const products = useResource<Product[]>("/products");
  const [actionError, setActionError] = useState<string>();
  const [running, setRunning] = useState<string>();

  async function run(action: "place" | "cancel") {
    setRunning(action);
    setActionError(undefined);
    try {
      const updated = await api<Order>("POST", `/orders/${encodeURIComponent(id)}/${action}`);
      order.setData(updated);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setRunning(undefined);
    }
  }

  if (order.loading) return <Loading />;
  if (order.error || !order.data) {
    return (
      <>
        <PageHeader title="Order" />
        <ErrorAlert path={PATH} message={order.error ?? "Order not found"} />
      </>
    );
  }
  const data = order.data;
  const productName = new Map((products.data ?? []).map((p) => [p.id, p.name]));

  return (
    <>
      <PageHeader
        eyebrow={<Link to="/orders">Orders</Link>}
        title={data.customer}
        description={<Status status={data.status} />}
        actions={
          <div className="app-actions">
            <Button
              type="button"
              variant="primary"
              data-testid="orders-action-place"
              disabled={running !== undefined}
              onClick={() => run("place")}
            >
              Place
            </Button>
            <Button
              type="button"
              variant="secondary"
              data-testid="orders-action-cancel"
              disabled={running !== undefined}
              onClick={() => run("cancel")}
            >
              Cancel
            </Button>
          </div>
        }
      />
      {actionError ? <ErrorAlert path={PATH} message={actionError} /> : null}
      <Card>
        <DescriptionList
          data-testid="orders-detail"
          items={[
            { label: "Id", value: data.id },
            { label: "Customer", value: data.customer },
            { label: "Status", value: data.status },
            { label: "Total", value: String(data.total) },
          ]}
        />
      </Card>
      <section className="app-section">
        <div className="app-section-header">
          <h2>Order lines</h2>
          {data.status === "draft" ? (
            <ButtonLink to={`/order-lines/new?orderId=${encodeURIComponent(data.id)}`}>Add line</ButtonLink>
          ) : null}
        </div>
        {lines.loading || products.loading ? (
          <Loading label="Loading order lines" />
        ) : lines.error ? (
          <ErrorAlert path="order-lines" message={lines.error} />
        ) : !lines.data || lines.data.length === 0 ? (
          <Empty path="order-lines" title="No lines on this order yet" />
        ) : (
          <Card>
            <DataTable
              path="order-lines"
              caption="Order lines"
              rows={lines.data}
              columns={[
                {
                  header: "Product",
                  cell: (l) => <Link to={`/order-lines/${l.id}`}>{productName.get(l.productId) ?? l.productId}</Link>,
                },
                { header: "Quantity", cell: (l) => String(l.quantity), align: "end" },
              ]}
            />
          </Card>
        )}
      </section>
    </>
  );
}

export function OrderForm() {
  const navigate = useNavigate();
  const [customer, setCustomer] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(undefined);
    const parsed = orderCreateSchema.safeParse({ customer });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const saved = await api<Order>("POST", "/orders", parsed.data);
      navigate(`/orders/${saved.id}`);
    } catch (e) {
      setFormError(errorMessage(e));
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader eyebrow={<Link to="/orders">Orders</Link>} title="New order" />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={saving}
          error={formError ? <span data-testid="orders-form-error">{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" variant="primary" data-testid="orders-submit" disabled={saving}>
                Create
              </Button>
              <ButtonLink to="/orders">Back</ButtonLink>
            </>
          }
        >
          <TextField
            id="orders-field-customer"
            data-testid="orders-field-customer"
            label="Customer"
            type="text"
            value={customer}
            onChange={(e) => setCustomer(e.target.value)}
            error={errors.customer}
          />
        </Form>
      </Card>
    </>
  );
}
