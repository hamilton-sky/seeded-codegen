import { DashboardShell, EmptyState, ThemeControl } from "panel-frame-ui";
import { Link, useRouter } from "./router.tsx";
import { ProductDetail, ProductForm, ProductsList } from "./pages/products.tsx";
import { OrderDetail, OrderForm, OrdersList } from "./pages/orders.tsx";
import { OrderLineDetail, OrderLineForm } from "./pages/order-lines.tsx";

function route(path: string) {
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const [resource, id, extra] = parts;
  if (parts.length === 0) return <ProductsList />;
  if (resource === "products") {
    if (!id) return <ProductsList />;
    if (id === "new" && !extra) return <ProductForm key="new" />;
    if (!extra) return <ProductDetail key={id} id={id} />;
    if (extra === "edit" && parts.length === 3) return <ProductForm key={`edit-${id}`} id={id} />;
  }
  if (resource === "orders") {
    if (!id) return <OrdersList />;
    if (id === "new" && !extra) return <OrderForm />;
    if (!extra) return <OrderDetail key={id} id={id} />;
  }
  if (resource === "order-lines") {
    if (id === "new" && !extra) return <OrderLineForm />;
    if (id && !extra) return <OrderLineDetail key={id} id={id} />;
  }
  return <EmptyState title="Page not found" description="There is nothing at this address." />;
}

export function App() {
  const { path } = useRouter();
  const section = path.split("/")[1] || "products";
  const nav = [
    { to: "/products", label: "Products", active: section === "products" },
    { to: "/orders", label: "Orders", active: section === "orders" || section === "order-lines" },
  ];
  return (
    <DashboardShell
      brand={<span className="pf-brand">Shop orders</span>}
      navigation={
        <div className="pf-sidebar-group">
          {nav.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="pf-sidebar-link"
              aria-current={item.active ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </div>
      }
      toolbar={<ThemeControl />}
    >
      <div className="app-page" key={path}>
        {route(path)}
      </div>
    </DashboardShell>
  );
}
