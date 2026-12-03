import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  DashboardShell,
  MotionProvider,
  PageHeader,
  PageTransition,
  SelectField,
  TextField,
  ThemeControl,
  ThemeProvider,
} from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { queryClient } from "./api.ts";
import { DetailPage } from "./detail.tsx";
import { FormPage } from "./form.tsx";
import { ListPage } from "./list.tsx";
import { BASE, Link, useLocation } from "./router.tsx";
import { resource, resources } from "./resources.ts";
import { useSession } from "./stores.ts";
import { staffRoles } from "../shared/users.ts";

function SessionControl() {
  const qc = useQueryClient();
  const { userId, role, setSession } = useSession();
  const [draftUser, setDraftUser] = useState(userId);
  const [draftRole, setDraftRole] = useState(role);
  return (
    <form
      className="app-user"
      aria-label="Who you are"
      onSubmit={(e) => {
        e.preventDefault();
        setSession(draftUser.trim(), draftUser.trim() ? draftRole : "");
        void qc.invalidateQueries();
      }}
    >
      <TextField
        id="session-user"
        label="User"
        placeholder="nobody"
        value={draftUser}
        onChange={(e) => setDraftUser(e.target.value)}
      />
      <SelectField id="session-role" label="Staff role" value={draftRole} onChange={(e) => setDraftRole(e.target.value)}>
        <option value="">none</option>
        {staffRoles.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </SelectField>
      <Button type="submit" variant="secondary">
        Sign in
      </Button>
    </form>
  );
}

function Routes({ pathname }: { pathname: string }) {
  const rest = pathname.startsWith(BASE) ? pathname.slice(BASE.length) : pathname;
  const parts = rest.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return <ListPage def={resources[0]!} />;
  const def = resource(parts[0]!);
  if (def) {
    if (parts.length === 1) return <ListPage def={def} />;
    if (parts.length === 2 && parts[1] === "new") return <FormPage def={def} />;
    if (parts.length === 2) return <DetailPage def={def} id={parts[1]!} />;
    if (parts.length === 3 && parts[2] === "edit") return <FormPage def={def} id={parts[1]!} />;
  }
  return (
    <div className="app-stack">
      <PageHeader title="Not found" />
      <Alert tone="error">There is no page at {pathname}.</Alert>
    </div>
  );
}

function App() {
  const { pathname } = useLocation();
  const parts = pathname.slice(BASE.length).split("/").filter(Boolean);
  const current = parts[0] ?? resources[0]!.path;
  return (
    <DashboardShell
      brand={<span className="pf-brand app-brand">hire.sh</span>}
      navigation={
        <nav className="pf-sidebar-group" aria-label="Sections">
          {resources.map((r) => (
            <Link key={r.path} className="pf-sidebar-link" to={`/${r.path}`} aria-current={current === r.path ? "page" : undefined}>
              {r.title}
            </Link>
          ))}
        </nav>
      }
      toolbar={
        <div className="app-row">
          <SessionControl />
          <ThemeControl />
        </div>
      }
    >
      <PageTransition transitionKey={pathname}>
        <Routes key={pathname} pathname={pathname} />
      </PageTransition>
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider initialTheme="dark" persistence={{ type: "localStorage", key: "panel-frame-theme" }}>
      <MotionProvider level="full">
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </MotionProvider>
    </ThemeProvider>
  </StrictMode>,
);
