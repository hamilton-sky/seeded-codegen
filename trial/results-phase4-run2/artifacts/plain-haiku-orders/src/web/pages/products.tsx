import { useState } from "react";
import { productCreateSchema, productPatchSchema } from "../../shared/product.ts";
import type { Product } from "../../shared/types.ts";
import { Alert, ConfirmDialog, DefinitionList } from "../components.tsx";
import { ResourceForm, type FieldDef } from "../ResourceForm.tsx";
import { api } from "../api.ts";
import { messageOf, useLoad } from "../load.ts";
import { Link, useRouter } from "../router.tsx";

export function ProductList() {
  const { navigate } = useRouter();
  const [state] = useLoad(() => api<Product[]>("GET", "products"), []);

  return (
    <section aria-busy={state.loading || undefined}>
      <div className="page-header">
        <h1>Products</h1>
        <button type="button" data-testid="products-new" onClick={() => navigate("/ui/products/new")}>
          New
        </button>
      </div>
      {state.loading ? (
        <p>Loading…</p>
      ) : state.error ? (
        <Alert testid="products-alert">{state.error}</Alert>
      ) : !state.data || state.data.length === 0 ? (
        <p data-testid="products-empty">No products yet.</p>
      ) : (
        <table data-testid="products-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Price</th>
              <th>Stock</th>
            </tr>
          </thead>
          <tbody>
            {state.data.map((product) => (
              <tr key={product.id} data-testid={`products-row-${product.id}`}>
                <td>
                  <Link to={`/ui/products/${product.id}`}>{product.name}</Link>
                </td>
                <td>{product.price}</td>
                <td>{product.stock}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function ProductDetail({ id }: { id: string }) {
  const { navigate } = useRouter();
  const [state] = useLoad(() => api<Product>("GET", `products/${id}`), [id]);
  const [actionError, setActionError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const product = state.data;
  const message = state.error ?? actionError;

  async function remove() {
    setDeleting(true);
    setActionError(undefined);
    try {
      await api("DELETE", `products/${id}`);
      navigate("/ui/products");
    } catch (err) {
      setActionError(messageOf(err));
      setConfirming(false);
      setDeleting(false);
    }
  }

  return (
    <section aria-busy={state.loading || undefined}>
      <h1>Product</h1>
      {message && <Alert testid="products-alert">{message}</Alert>}
      {product && (
        <>
          <DefinitionList
            testid="products-detail"
            rows={[
              ["Id", product.id],
              ["Name", product.name],
              ["Price", String(product.price)],
              ["Stock", String(product.stock)],
            ]}
          />
          <div className="actions">
            <button type="button" data-testid="products-edit" onClick={() => navigate(`/ui/products/${id}/edit`)}>
              Edit
            </button>
            <button type="button" data-testid="products-delete" onClick={() => setConfirming(true)}>
              Delete
            </button>
          </div>
          {confirming && (
            <ConfirmDialog
              message={`Delete the product "${product.name}"?`}
              confirmTestId="products-confirm-delete"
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

const productFields: FieldDef[] = [
  { name: "name", label: "Name", kind: "text" },
  { name: "price", label: "Price", kind: "number" },
  { name: "stock", label: "Stock", kind: "number" },
];

// The new form (no id) or the edit form (with id).
export function ProductForm({ id }: { id?: string }) {
  const [state] = useLoad<Product | undefined>(
    () => (id ? api<Product>("GET", `products/${id}`) : Promise.resolve(undefined)),
    [id],
  );

  if (state.loading) {
    return (
      <section aria-busy="true">
        <h1>{id ? "Edit product" : "New product"}</h1>
        <p>Loading…</p>
      </section>
    );
  }
  if (state.error) return <Alert testid="products-alert">{state.error}</Alert>;

  const product = state.data;
  return (
    <section>
      <h1>{id ? "Edit product" : "New product"}</h1>
      <ResourceForm
        path="products"
        fields={productFields}
        schema={id ? productPatchSchema : productCreateSchema}
        initial={{
          name: product?.name ?? "",
          price: product ? String(product.price) : "",
          stock: product ? String(product.stock) : "",
        }}
        submitLabel={id ? "Save" : "Create"}
        send={async (payload) => {
          const saved = id
            ? await api<Product>("PATCH", `products/${id}`, payload)
            : await api<Product>("POST", "products", payload);
          return `/ui/products/${saved.id}`;
        }}
      />
    </section>
  );
}
