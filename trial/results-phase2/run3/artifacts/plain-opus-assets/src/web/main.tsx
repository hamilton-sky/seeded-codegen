import { StrictMode, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  Alert,
  DashboardShell,
  MotionProvider,
  PageTransition,
  SelectField,
  TextField,
  ThemeControl,
  ThemeProvider,
} from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { queryClient } from "./api.ts";
import { Link, useLocation } from "./router.tsx";
import { useSession } from "./stores.ts";
import { PeopleList, PersonDetail, PersonEdit, PersonNew } from "./pages/people.tsx";
import { LaptopDetail, LaptopEdit, LaptopNew, LaptopsList } from "./pages/laptops.tsx";
import { LicenceDetail, LicenceEdit, LicenceNew, LicencesList } from "./pages/licences.tsx";
import { SeatDetail, SeatNew, SeatsList } from "./pages/licence-seats.tsx";

const NAV = [
  { path: "people", label: "People" },
  { path: "laptops", label: "Laptops" },
  { path: "licences", label: "Licences" },
  { path: "licence-seats", label: "Licence seats" },
] as const;

function route(path: string, search: URLSearchParams): ReactNode {
  const [res = "people", a, b, ...rest] = path.split("/").filter(Boolean);
  if (rest.length) return null;
  if (res === "people") {
    if (!a) return <PeopleList search={search} />;
    if (a === "new" && !b) return <PersonNew />;
    if (!b) return <PersonDetail id={a} />;
    if (b === "edit") return <PersonEdit id={a} />;
  }
  if (res === "laptops") {
    if (!a) return <LaptopsList search={search} />;
    if (a === "new" && !b) return <LaptopNew />;
    if (!b) return <LaptopDetail id={a} />;
    if (b === "edit") return <LaptopEdit id={a} />;
  }
  if (res === "licences") {
    if (!a) return <LicencesList />;
    if (a === "new" && !b) return <LicenceNew />;
    if (!b) return <LicenceDetail id={a} />;
    if (b === "edit") return <LicenceEdit id={a} />;
  }
  if (res === "licence-seats") {
    if (!a) return <SeatsList search={search} />;
    if (a === "new" && !b) return <SeatNew search={search} />;
    if (!b) return <SeatDetail id={a} />;
  }
  return null;
}

function Toolbar() {
  const { user, role, setUser, setRole } = useSession();
  return (
    <div className="toolbar">
      <TextField
        id="session-user"
        label="Signed in as"
        placeholder="user name"
        value={user}
        onChange={(e) => setUser(e.target.value)}
        onBlur={() => queryClient.invalidateQueries()}
      />
      <SelectField
        id="session-role"
        label="Role"
        value={role}
        onChange={(e) => {
          setRole(e.target.value);
          queryClient.invalidateQueries();
        }}
      >
        <option value="">staff</option>
        <option value="it">it</option>
      </SelectField>
      <ThemeControl />
    </div>
  );
}

function App() {
  const { path, search, key } = useLocation();
  const current = path.split("/").filter(Boolean)[0] ?? "people";
  const page = route(path, search);

  // The shell's narrow-screen menu button, named for the page objects.
  useEffect(() => {
    document.querySelector(".pf-mobile-menu-button")?.setAttribute("data-testid", "nav-menu-button");
  });

  return (
    <DashboardShell
      brand={<span className="brand">IT ASSETS</span>}
      navigation={
        <nav className="pf-sidebar-group" aria-label="Main">
          <span className="pf-sidebar-group-label">Inventory</span>
          {NAV.map((n) => (
            <Link
              key={n.path}
              to={`/${n.path}`}
              className="pf-sidebar-link"
              data-testid={`nav-${n.path}`}
              aria-current={current === n.path ? "page" : undefined}
            >
              {n.label}
            </Link>
          ))}
        </nav>
      }
      toolbar={<Toolbar />}
    >
      <PageTransition transitionKey={path}>
        {page ?? (
          <Alert tone="error" data-testid={`${current}-alert`}>
            Page not found: {key}
          </Alert>
        )}
      </PageTransition>
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={{ type: "localStorage", key: "panel-frame-theme" }} initialTheme="dark">
      <MotionProvider level="full">
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </MotionProvider>
    </ThemeProvider>
  </StrictMode>,
);
