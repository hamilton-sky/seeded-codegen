import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, DescriptionList, Form, PageHeader, TextField } from "panel-frame-ui";
import { productCreateSchema, productUpdateSchema, type Product } from "../../shared/products.ts";
import { fieldErrors } from "../../shared/errors.ts";
import { api, errorMessage } from "../api.ts";
import {
  ButtonLink,
  DataTable,
  DeleteControl,
  Empty,
  ErrorAlert,
  Link,
  Loading,
  numberInput,
  useResource,
} from "../components.tsx";
import { useNavigate } from "../router.tsx";

const PATH = "products";

export function ProductsList() {
  const { data, error, loading } = useResource<Product[]>("/products");
  return (
    <>
      <PageHeader
        title="Products"
        description="What the shop sells, its price in cents and how many are in stock."
        actions={
          <ButtonLink to="/products/new" testId="products-new" variant="primary">
            New
          </ButtonLink>
        }
      />
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorAlert path={PATH} message={error} />
      ) : !data || data.length === 0 ? (
        <Empty path={PATH} title="No products yet" />
      ) : (
        <Card>
          <DataTable
            path={PATH}
            caption="Products"
            rows={data}
            columns={[
              { header: "Name", cell: (p) => <Link to={`/products/${p.id}`}>{p.name}</Link> },
              { header: "Price", cell: (p) => String(p.price), align: "end" },
              { header: "Stock", cell: (p) => String(p.stock), align: "end" },
            ]}
          />
        </Card>
      )}
    </>
  );
}

export function ProductDetail({ id }: { id: string }) {
  const { data, error, loading } = useResource<Product>(`/products/${encodeURIComponent(id)}`);
  const [actionError, setActionError] = useState<string>();

  if (loading) return <Loading />;
  if (error || !data) {
    return (
      <>
        <PageHeader title="Product" />
        <ErrorAlert path={PATH} message={error ?? "Product not found"} />
      </>
    );
  }
  return (
    <>
      <PageHeader
        eyebrow={<Link to="/products">Products</Link>}
        title={data.name}
        actions={
          <div className="app-actions">
            <ButtonLink to={`/products/${data.id}/edit`} testId="products-edit">
              Edit
            </ButtonLink>
            <DeleteControl
              path={PATH}
              url={`/products/${encodeURIComponent(data.id)}`}
              title={`Delete ${data.name}?`}
              after="/products"
              onError={setActionError}
            />
          </div>
        }
      />
      {actionError ? <ErrorAlert path={PATH} message={actionError} /> : null}
      <Card>
        <DescriptionList
          data-testid="products-detail"
          items={[
            { label: "Id", value: data.id },
            { label: "Name", value: data.name },
            { label: "Price", value: String(data.price) },
            { label: "Stock", value: String(data.stock) },
          ]}
        />
      </Card>
    </>
  );
}

type Values = { name: string; price: string; stock: string };

export function ProductForm({ id }: { id?: string }) {
  const navigate = useNavigate();
  const editing = id !== undefined;
  const [values, setValues] = useState<Values>({ name: "", price: "", stock: "" });
  const [loading, setLoading] = useState(editing);
  const [loadError, setLoadError] = useState<string>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) return;
    let alive = true;
    setLoading(true);
    api<Product>("GET", `/products/${encodeURIComponent(id)}`)
      .then((p) => {
        if (!alive) return;
        setValues({ name: p.name, price: String(p.price), stock: String(p.stock) });
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setLoadError(errorMessage(e));
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [editing, id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(undefined);
    const input = { name: values.name, price: numberInput(values.price), stock: numberInput(values.stock) };
    const parsed = (editing ? productUpdateSchema : productCreateSchema).safeParse(input);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    if (editing && values.name.trim() === "") {
      setErrors({ name: "Name is required" });
      return;
    }
    if (editing && values.price.trim() === "") {
      setErrors({ price: "Price is required" });
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const saved = editing
        ? await api<Product>("PATCH", `/products/${encodeURIComponent(id)}`, parsed.data)
        : await api<Product>("POST", "/products", parsed.data);
      navigate(`/products/${saved.id}`);
    } catch (e) {
      setFormError(errorMessage(e));
      setSaving(false);
    }
  }

  const set = (key: keyof Values) => (event: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: event.target.value }));

  if (loading) return <Loading />;
  if (loadError) {
    return (
      <>
        <PageHeader title="Edit product" />
        <ErrorAlert path={PATH} message={loadError} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={<Link to="/products">Products</Link>}
        title={editing ? "Edit product" : "New product"}
      />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={saving}
          error={formError ? <span data-testid="products-form-error">{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" variant="primary" data-testid="products-submit" disabled={saving}>
                {editing ? "Save" : "Create"}
              </Button>
              <ButtonLink to={editing ? `/products/${id}` : "/products"}>Back</ButtonLink>
            </>
          }
        >
          <TextField
            id="products-field-name"
            data-testid="products-field-name"
            label="Name"
            type="text"
            value={values.name}
            onChange={set("name")}
            error={errors.name}
          />
          <TextField
            id="products-field-price"
            data-testid="products-field-price"
            label="Price"
            type="text"
            inputMode="numeric"
            hint="In cents, for example 250 for 2.50"
            value={values.price}
            onChange={set("price")}
            error={errors.price}
          />
          <TextField
            id="products-field-stock"
            data-testid="products-field-stock"
            label="Stock"
            type="text"
            inputMode="numeric"
            hint="Leave empty for 0"
            value={values.stock}
            onChange={set("stock")}
            error={errors.stock}
          />
        </Form>
      </Card>
    </>
  );
}
