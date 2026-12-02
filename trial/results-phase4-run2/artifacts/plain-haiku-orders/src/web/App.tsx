import { useState, type ReactNode } from "react";
import { OrderDetail, OrderList, OrderNew } from "./pages/orders.tsx";
import { OrderLineDetail, OrderLineNew } from "./pages/order-lines.tsx";
import { ProductDetail, ProductForm, ProductList } from "./pages/products.tsx";
import { Link, useRouter } from "./router.tsx";

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === "dark");

  function toggle() {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    try {
      localStorage.setItem("panel-frame-theme", next ? "dark" : "light");
    } catch {
      // Storage may be blocked; the theme still applies for this page.
    }
  }

  return (
    <button type="button" onClick={toggle}>
      {dark ? "Light theme" : "Dark theme"}
    </button>
  );
}

// parts are the path segments after /ui, e.g. ["products", "<id>", "edit"].
function renderRoute(parts: string[], query: URLSearchParams): ReactNode {
  const [resource, id, action] = parts;
  if (resource === undefined) return <ProductList />;

  if (resource === "products") {
    if (id === undefined) return <ProductList />;
    if (id === "new") return <ProductForm />;
    if (action === undefined) return <ProductDetail id={id} />;
    if (action === "edit") return <ProductForm id={id} />;
  }

  if (resource === "orders") {
    if (id === undefined) return <OrderList />;
    if (id === "new") return <OrderNew />;
    if (action === undefined) return <OrderDetail id={id} />;
  }

  if (resource === "order-lines") {
    if (id === "new") return <OrderLineNew presetOrderId={query.get("orderId") ?? ""} />;
    if (id !== undefined && action === undefined) return <OrderLineDetail id={id} />;
  }

  return <p role="alert">Page not found.</p>;
}

export function App() {
  const { path } = useRouter();
  const url = new URL(path, "http://localhost");
  const parts = url.pathname
    .replace(/^\/ui(?=\/|$)/, "")
    .split("/")
    .filter((part) => part !== "");

  return (
    <>
      <header className="topbar">
        <nav aria-label="Main">
          <Link to="/ui/products">Products</Link>
          <Link to="/ui/orders">Orders</Link>
        </nav>
        <ThemeToggle />
      </header>
      <main>{renderRoute(parts, url.searchParams)}</main>
    </>
  );
}
