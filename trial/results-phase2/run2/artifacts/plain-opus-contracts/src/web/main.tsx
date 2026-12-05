import "panel-frame-ui/styles.css";
import "./theme.css";
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { DashboardShell, MotionProvider, PaletteProvider, ThemeControl, ThemeProvider } from "panel-frame-ui";
import { queryClient } from "./api.ts";
import { initialPalette, ownPalettes, palettePersistence } from "./palette.ts";
import { Link, useLocation } from "./router.tsx";
import { SupplierDetail, SupplierForm, SupplierList } from "./pages/suppliers.tsx";
import { ContractDetail, ContractForm, ContractList } from "./pages/contracts.tsx";

const themePersistence = { type: "localStorage", key: "panel-frame-theme" } as const;

function Routes() {
  const { path } = useLocation();
  const parts = path.split("/").filter(Boolean);
  const [resource = "suppliers", id, sub] = parts;
  if (resource === "suppliers") {
    if (!id) return <SupplierList />;
    if (id === "new") return <SupplierForm key="new" />;
    if (sub === "edit") return <SupplierForm key={`edit-${id}`} id={id} />;
    return <SupplierDetail key={id} id={id} />;
  }
  if (resource === "contracts") {
    if (!id) return <ContractList />;
    if (id === "new") return <ContractForm key="new" />;
    if (sub === "edit") return <ContractForm key={`edit-${id}`} id={id} />;
    return <ContractDetail key={id} id={id} />;
  }
  return <p className="app-muted">There is no page here. Choose Suppliers or Contracts.</p>;
}

function Navigation() {
  const { path } = useLocation();
  const current = path.split("/")[1] || "suppliers";
  const link = (to: string, label: string) => (
    <Link
      to={`/${to}`}
      className="pf-sidebar-link"
      data-testid={`nav-${to}`}
      aria-current={current === to ? "page" : undefined}
    >
      {label}
    </Link>
  );
  return (
    <div className="pf-sidebar-group">
      <span className="pf-sidebar-group-label">Procurement</span>
      {link("suppliers", "Suppliers")}
      {link("contracts", "Contracts")}
    </div>
  );
}

function App() {
  useEffect(() => {
    document.querySelector(".pf-mobile-menu-button")?.setAttribute("data-testid", "nav-menu-button");
  });
  return (
    <DashboardShell
      brand={<span className="app-brand">Vendor contracts</span>}
      navigation={<Navigation />}
      toolbar={<ThemeControl />}
    >
      <Routes />
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={themePersistence} initialTheme="light">
      <PaletteProvider own={ownPalettes} initial={initialPalette} persistence={palettePersistence}>
        <MotionProvider level="none">
          <QueryClientProvider client={queryClient}>
            <App />
          </QueryClientProvider>
        </MotionProvider>
      </PaletteProvider>
    </ThemeProvider>
  </StrictMode>,
);
