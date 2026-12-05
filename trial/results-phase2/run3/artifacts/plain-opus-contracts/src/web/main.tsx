import "panel-frame-ui/styles.css";
import "./theme.css";
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { DashboardShell, MotionProvider, PaletteProvider, ThemeControl, ThemeProvider } from "panel-frame-ui";
import { queryClient } from "./api.ts";
import { Link, useLocation } from "./router.tsx";
import { paletteOptions, themePersistence } from "./theme-options.ts";
import { SupplierDetail, SupplierForm, SuppliersList } from "./suppliers.tsx";
import { ContractDetail, ContractForm, ContractsList } from "./contracts.tsx";

function Page() {
  const { path } = useLocation();
  const parts = path.split("/").filter(Boolean);
  const [resource, id, sub] = parts;
  if (parts.length === 0) return <SuppliersList />;
  if (resource === "suppliers") {
    if (!id) return <SuppliersList />;
    if (id === "new" && !sub) return <SupplierForm />;
    if (sub === "edit") return <SupplierForm id={id} />;
    if (!sub) return <SupplierDetail id={id} />;
  }
  if (resource === "contracts") {
    if (!id) return <ContractsList />;
    if (id === "new" && !sub) return <ContractForm />;
    if (sub === "edit") return <ContractForm id={id} />;
    if (!sub) return <ContractDetail id={id} />;
  }
  return <p>This page does not exist.</p>;
}

function Shell() {
  const { path } = useLocation();
  const section = path === "/" ? "suppliers" : path.split("/")[1];

  useEffect(() => {
    const button = document.querySelector(".pf-mobile-menu-button");
    if (button) button.setAttribute("data-testid", "nav-menu-button");
  });

  return (
    <DashboardShell
      brand={<span className="app-brand">Vendor contracts</span>}
      navigation={
        <>
          <Link
            to="/contracts"
            className="pf-sidebar-link"
            data-testid="nav-contracts"
            aria-current={section === "contracts" ? "page" : undefined}
          >
            Contracts
          </Link>
          <Link
            to="/suppliers"
            className="pf-sidebar-link"
            data-testid="nav-suppliers"
            aria-current={section === "suppliers" ? "page" : undefined}
          >
            Suppliers
          </Link>
        </>
      }
      toolbar={<ThemeControl />}
    >
      <Page />
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={themePersistence}>
      <PaletteProvider {...paletteOptions}>
        <MotionProvider level="none">
          <QueryClientProvider client={queryClient}>
            <Shell />
          </QueryClientProvider>
        </MotionProvider>
      </PaletteProvider>
    </ThemeProvider>
  </StrictMode>,
);
