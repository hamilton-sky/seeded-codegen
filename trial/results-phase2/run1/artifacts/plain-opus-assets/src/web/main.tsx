import { StrictMode, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  Button,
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
import { ROLE_KEY, USER_KEY, queryClient } from "./api.ts";
import { Link, useRoute } from "./router.tsx";
import {
  LaptopDetail,
  LaptopForm,
  LaptopsList,
  LicenceDetail,
  LicenceForm,
  LicencesList,
  PeopleList,
  PersonDetail,
  PersonForm,
  SeatDetail,
  SeatForm,
  SeatsList,
} from "./pages.tsx";
import { ErrorAlert } from "./ui.tsx";

const resources = [
  { path: "people", label: "People" },
  { path: "laptops", label: "Laptops" },
  { path: "licences", label: "Licences" },
  { path: "licence-seats", label: "Licence seats" },
] as const;

type Pages = {
  list: () => ReactNode;
  form?: (id?: string) => ReactNode;
  detail: (id: string) => ReactNode;
  editable: boolean;
};

const pages: Record<string, Pages> = {
  people: {
    list: () => <PeopleList />,
    form: (id) => <PersonForm key={id ?? "new"} id={id} />,
    detail: (id) => <PersonDetail key={id} id={id} />,
    editable: true,
  },
  laptops: {
    list: () => <LaptopsList />,
    form: (id) => <LaptopForm key={id ?? "new"} id={id} />,
    detail: (id) => <LaptopDetail key={id} id={id} />,
    editable: true,
  },
  licences: {
    list: () => <LicencesList />,
    form: (id) => <LicenceForm key={id ?? "new"} id={id} />,
    detail: (id) => <LicenceDetail key={id} id={id} />,
    editable: true,
  },
  "licence-seats": {
    list: () => <SeatsList />,
    form: () => <SeatForm />,
    detail: (id) => <SeatDetail key={id} id={id} />,
    editable: false,
  },
};

function Page({ segments }: { segments: string[] }) {
  const [resource, id, sub] = segments;
  if (!resource) return pages.people!.list();
  const p = pages[resource];
  if (!p) return <ErrorAlert path="home" error="There is no such page." />;
  if (!id) return p.list();
  if (id === "new" && !sub) return p.form?.();
  if (!sub) return p.detail(decodeURIComponent(id));
  if (sub === "edit" && p.editable) return p.form?.(decodeURIComponent(id));
  return <ErrorAlert path={resource} error="There is no such page." />;
}

/** Who the UI acts as, kept in localStorage; it starts with nobody. */
function SignIn() {
  const [user, setUser] = useState(() => localStorage.getItem(USER_KEY) ?? "");
  const [role, setRole] = useState(() => localStorage.getItem(ROLE_KEY) ?? "");
  const [current, setCurrent] = useState(() => localStorage.getItem(USER_KEY));
  function apply(nextUser: string, nextRole: string) {
    if (nextUser.trim()) {
      localStorage.setItem(USER_KEY, nextUser.trim());
      if (nextRole) localStorage.setItem(ROLE_KEY, nextRole);
      else localStorage.removeItem(ROLE_KEY);
      setCurrent(nextUser.trim());
    } else {
      localStorage.removeItem(USER_KEY);
      localStorage.removeItem(ROLE_KEY);
      setCurrent(null);
    }
    void queryClient.invalidateQueries();
  }
  return (
    <form
      className="app-signin"
      aria-label="Sign in"
      onSubmit={(e) => {
        e.preventDefault();
        apply(user, role);
      }}
    >
      <TextField id="signin-user" label="User name" value={user} onChange={(e) => setUser(e.target.value)} />
      <SelectField id="signin-role" label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="">staff</option>
        <option value="it">it</option>
      </SelectField>
      <Button type="submit" variant="secondary">
        Sign in
      </Button>
      {current && (
        <Button
          type="button"
          variant="quiet"
          onClick={() => {
            setUser("");
            setRole("");
            apply("", "");
          }}
        >
          Sign out
        </Button>
      )}
    </form>
  );
}

function App() {
  const { segments, path } = useRoute();
  const active = segments[0] ?? "people";
  useEffect(() => {
    document.querySelector(".pf-mobile-menu-button")?.setAttribute("data-testid", "nav-menu-button");
  });
  useEffect(() => {
    const r = resources.find((x) => x.path === active);
    document.title = `${r?.label ?? "IT assets"} · IT assets`;
  }, [active]);
  return (
    <DashboardShell
      brand={<span className="pf-brand app-brand">it-assets</span>}
      navigation={
        <nav className="pf-sidebar-group" aria-label="Main">
          {resources.map((r) => (
            <Link
              key={r.path}
              to={`/ui/${r.path}`}
              className="pf-sidebar-link"
              data-testid={`nav-${r.path}`}
              aria-current={active === r.path ? "page" : undefined}
            >
              {r.label}
            </Link>
          ))}
        </nav>
      }
      toolbar={
        <div className="app-actions">
          <SignIn />
          <ThemeControl />
        </div>
      }
    >
      <PageTransition transitionKey={path}>
        <Page segments={segments} />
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
