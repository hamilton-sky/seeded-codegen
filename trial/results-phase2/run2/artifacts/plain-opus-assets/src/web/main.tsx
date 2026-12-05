import { StrictMode, useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  Button,
  DashboardShell,
  EmptyState,
  MotionProvider,
  PageTransition,
  ThemeControl,
  ThemeProvider,
  TextField,
} from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { queryClient, ROLE_KEY, USER_KEY } from "./api.ts";
import { DetailPage } from "./DetailPage.tsx";
import { FormPage } from "./FormPage.tsx";
import { ListPage } from "./ListPage.tsx";
import { Link, useLocation } from "./router.tsx";
import { resourceOf, resources } from "./resources.ts";

function SignIn() {
  const [user, setUser] = useState(() => localStorage.getItem(USER_KEY) ?? "");
  const [role, setRole] = useState(() => localStorage.getItem(ROLE_KEY) ?? "");
  const [saved, setSaved] = useState(false);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (user.trim()) localStorage.setItem(USER_KEY, user.trim());
    else localStorage.removeItem(USER_KEY);
    if (role.trim()) localStorage.setItem(ROLE_KEY, role.trim());
    else localStorage.removeItem(ROLE_KEY);
    setSaved(true);
    void queryClient.invalidateQueries();
  };
  return (
    <form className="app-signin" onSubmit={onSubmit} aria-label="Who you are">
      <TextField
        id="signin-user"
        label="User name"
        value={user}
        onChange={(e) => {
          setUser(e.target.value);
          setSaved(false);
        }}
      />
      <TextField
        id="signin-role"
        label="Role"
        placeholder="it"
        value={role}
        onChange={(e) => {
          setRole(e.target.value);
          setSaved(false);
        }}
      />
      <Button type="submit" variant="secondary">
        {saved ? "Signed in" : "Sign in"}
      </Button>
    </form>
  );
}

function Page() {
  const { path, search } = useLocation();
  const parts = path.split("/").filter(Boolean);
  if (parts.length === 0) return <ListPage def={resources[0]!} search={search} />;
  const def = resourceOf(parts[0]!);
  if (def) {
    if (parts.length === 1) return <ListPage def={def} search={search} />;
    if (parts.length === 2 && parts[1] === "new") return <FormPage key={`${def.path}:new`} def={def} search={search} />;
    if (parts.length === 2) return <DetailPage key={`${def.path}:${parts[1]}`} def={def} id={parts[1]!} />;
    if (parts.length === 3 && parts[2] === "edit" && def.editable) {
      return <FormPage key={`${def.path}:${parts[1]}:edit`} def={def} id={parts[1]!} />;
    }
  }
  return (
    <EmptyState
      title="Page not found"
      description="Nothing lives at this address."
      action={<Link to="/">Go to the people list</Link>}
    />
  );
}

function App() {
  const { path, key } = useLocation();
  const current = path.split("/").filter(Boolean)[0] ?? resources[0]!.path;

  useEffect(() => {
    const button = document.querySelector(".pf-mobile-menu-button");
    if (button) button.setAttribute("data-testid", "nav-menu-button");
  });

  return (
    <DashboardShell
      brand={<span className="pf-brand app-brand">it-assets</span>}
      navigation={
        <nav className="pf-sidebar-group" aria-label="Resources">
          <span className="pf-sidebar-group-label">Inventory</span>
          {resources.map((r) => (
            <Link
              key={r.path}
              to={`/${r.path}`}
              className="pf-sidebar-link"
              data-testid={`nav-${r.path}`}
              aria-current={current === r.path ? "page" : undefined}
            >
              {r.title}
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
      <PageTransition transitionKey={key.split("?")[0] ?? key}>
        <Page />
      </PageTransition>
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={{ type: "localStorage", key: "panel-frame-theme" }}>
      <MotionProvider level="full">
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </MotionProvider>
    </ThemeProvider>
  </StrictMode>,
);
