import { useState, type FormEvent } from "react";
import { Button, Card, DescriptionList, Form, PageHeader, SelectField, TextField } from "panel-frame-ui";
import { orderLineCreateSchema, type OrderLine } from "../../shared/order-lines.ts";
import type { Order } from "../../shared/orders.ts";
import type { Product } from "../../shared/products.ts";
import { fieldErrors } from "../../shared/errors.ts";
import { api, errorMessage } from "../api.ts";
import { ButtonLink, DeleteControl, ErrorAlert, Link, Loading, numberInput, useResource } from "../components.tsx";
import { useNavigate, useRouter } from "../router.tsx";

const PATH = "order-lines";

export function OrderLineDetail({ id }: { id: string }) {
  const line = useResource<OrderLine>(`/order-lines/${encodeURIComponent(id)}`);
  const orderId = line.data?.orderId;
  const productId = line.data?.productId;
  const order = useResource<Order>(orderId ? `/orders/${encodeURIComponent(orderId)}` : null);
  const product = useResource<Product>(productId ? `/products/${encodeURIComponent(productId)}` : null);
  const [actionError, setActionError] = useState<string>();

  if (line.loading) return <Loading />;
  if (line.error || !line.data) {
    return (
      <>
        <PageHeader title="Order line" />
        <ErrorAlert path={PATH} message={line.error ?? "Order line not found"} />
      </>
    );
  }
  if (order.loading || product.loading) return <Loading />;
  const data = line.data;
  const orderName = order.data?.customer ?? data.orderId;
  const productName = product.data?.name ?? data.productId;

  return (
    <>
      <PageHeader
        eyebrow={<Link to={`/orders/${data.orderId}`}>Order of {orderName}</Link>}
        title={`${data.quantity} × ${productName}`}
        actions={
          <div className="app-actions">
            <DeleteControl
              path={PATH}
              url={`/order-lines/${encodeURIComponent(data.id)}`}
              title="Delete this order line?"
              after="/"
              onError={setActionError}
            />
          </div>
        }
      />
      {actionError ? <ErrorAlert path={PATH} message={actionError} /> : null}
      <Card>
        <DescriptionList
          data-testid="order-lines-detail"
          items={[
            { label: "Id", value: data.id },
            { label: "Order", value: <Link to={`/orders/${data.orderId}`}>{orderName}</Link> },
            { label: "Product", value: <Link to={`/products/${data.productId}`}>{productName}</Link> },
            { label: "Quantity", value: String(data.quantity) },
          ]}
        />
      </Card>
    </>
  );
}

export function OrderLineForm() {
  const navigate = useNavigate();
  const { search } = useRouter();
  const orders = useResource<Order[]>("/orders");
  const products = useResource<Product[]>("/products");
  const [values, setValues] = useState(() => ({
    orderId: new URLSearchParams(search).get("orderId") ?? "",
    productId: "",
    quantity: "",
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(undefined);
    const parsed = orderLineCreateSchema.safeParse({
      orderId: values.orderId,
      productId: values.productId,
      quantity: numberInput(values.quantity),
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const saved = await api<OrderLine>("POST", "/order-lines", parsed.data);
      navigate(`/order-lines/${saved.id}`);
    } catch (e) {
      setFormError(errorMessage(e));
      setSaving(false);
    }
  }

  const set = (key: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: event.target.value }));

  const loadError = orders.error ?? products.error;

  return (
    <>
      <PageHeader eyebrow={<Link to="/orders">Orders</Link>} title="New order line" />
      {loadError ? <ErrorAlert path={PATH} message={loadError} /> : null}
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={saving}
          error={formError ? <span data-testid="order-lines-form-error">{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" variant="primary" data-testid="order-lines-submit" disabled={saving}>
                Create
              </Button>
              <ButtonLink to={values.orderId ? `/orders/${values.orderId}` : "/orders"}>Back</ButtonLink>
            </>
          }
        >
          <SelectField
            id="order-lines-field-orderId"
            data-testid="order-lines-field-orderId"
            label="Order"
            value={values.orderId}
            onChange={set("orderId")}
            error={errors.orderId}
          >
            <option value=""></option>
            {(orders.data ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.customer}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="order-lines-field-productId"
            data-testid="order-lines-field-productId"
            label="Product"
            value={values.productId}
            onChange={set("productId")}
            error={errors.productId}
          >
            <option value=""></option>
            {(products.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectField>
          <TextField
            id="order-lines-field-quantity"
            data-testid="order-lines-field-quantity"
            label="Quantity"
            type="text"
            inputMode="numeric"
            value={values.quantity}
            onChange={set("quantity")}
            error={errors.quantity}
          />
        </Form>
      </Card>
    </>
  );
}
