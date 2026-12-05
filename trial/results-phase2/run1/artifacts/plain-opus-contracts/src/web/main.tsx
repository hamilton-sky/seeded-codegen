import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { DashboardShell, PaletteProvider, ThemeControl, ThemeProvider } from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { queryClient } from "./api.ts";
import { Link, useLocation, withQuery } from "./router.tsx";
import { initialTheme, paletteOptions, themePersistence } from "./theme-options.ts";
import { inDays } from "./format.ts";
import { SupplierDetail, SupplierForm, SupplierList } from "./pages/suppliers.tsx";
import { ContractDetail, ContractForm, ContractList } from "./pages/contracts.tsx";
import { Alert } from "panel-frame-ui";

function Page() {
  const { path } = useLocation();
  const parts = path.split("/").filter(Boolean);
  const [resource, id, sub] = parts;
  if (parts.length === 0) return <SupplierList />;
  if (resource === "suppliers") {
    if (!id) return <SupplierList />;
    if (id === "new" && !sub) return <SupplierForm />;
    if (sub === "edit") return <SupplierForm id={id} />;
    if (!sub) return <SupplierDetail id={id} />;
  }
  if (resource === "contracts") {
    if (!id) return <ContractList />;
    if (id === "new" && !sub) return <ContractForm />;
    if (sub === "edit") return <ContractForm id={id} />;
    if (!sub) return <ContractDetail id={id} />;
  }
  return <Alert tone="error">This page does not exist.</Alert>;
}

function Navigation() {
  const { path, search } = useLocation();
  const dueSoon = withQuery("/contracts", { "noticeBy.gte": inDays(0), "noticeBy.lte": inDays(42), status: "active" });
  const onDueSoon = path === "/contracts" && search.get("noticeBy.lte") !== null;
  const current = (p: string) => (path === p || path.startsWith(`${p}/`) || (p === "/suppliers" && path === "/") ? "page" : undefined);
  return (
    <div className="pf-sidebar-group">
      <span className="pf-sidebar-group-label">Procurement</span>
      <Link to="/suppliers" className="pf-sidebar-link" data-testid="nav-suppliers" aria-current={current("/suppliers")}>
        Suppliers
      </Link>
      <Link
        to="/contracts"
        className="pf-sidebar-link"
        data-testid="nav-contracts"
        aria-current={!onDueSoon ? current("/contracts") : undefined}
      >
        Contracts
      </Link>
      <Link to={dueSoon} className="pf-sidebar-link" aria-current={onDueSoon ? "page" : undefined}>
        Notice due (6 weeks)
      </Link>
    </div>
  );
}

function App() {
  useEffect(() => {
    // The shell's drawer button carries the test id the page objects look for.
    const tag = () => document.querySelector(".pf-mobile-menu-button")?.setAttribute("data-testid", "nav-menu-button");
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return (
    <DashboardShell
      brand={<span className="app-brand">Vendor contracts</span>}
      navigation={<Navigation />}
      toolbar={<ThemeControl />}
    >
      <Page />
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={themePersistence} initialTheme={initialTheme}>
      <PaletteProvider own={paletteOptions.own} initial={paletteOptions.initial} persistence={paletteOptions.persistence}>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </PaletteProvider>
    </ThemeProvider>
  </StrictMode>,
);
