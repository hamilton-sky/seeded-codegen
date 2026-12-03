import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import {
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
import { resourceOrder, resources, type ResourcePath } from "./resources.ts";
import { DetailPage, FormPage, ListPage } from "./pages.tsx";
import { useIdentity, type StaffRole } from "./stores.ts";

const themePersistence = { type: "localStorage", key: "panel-frame-theme" } as const;

function IdentityBar() {
  const userId = useIdentity((s) => s.userId);
  const role = useIdentity((s) => s.role);
  const set = useIdentity((s) => s.set);
  return (
    <div className="app-identity">
      <TextField
        id="identity-user"
        label="Acting as"
        value={userId}
        onChange={(e) => set({ userId: e.target.value })}
        onBlur={() => queryClient.invalidateQueries()}
      />
      <SelectField
        id="identity-role"
        label="Staff role"
        value={role}
        onChange={(e) => set({ role: e.target.value as StaffRole })}
      >
        <option value="">none (candidate)</option>
        <option value="recruiter">recruiter</option>
        <option value="interviewer">interviewer</option>
        <option value="manager">manager</option>
      </SelectField>
      <ThemeControl />
    </div>
  );
}

function Routes({ pathname }: { pathname: string }) {
  const rest = pathname.replace(/^\/ui\/?/, "").replace(/\/$/, "");
  const parts = rest ? rest.split("/").map(decodeURIComponent) : [];
  const path = (parts[0] ?? "openings") as ResourcePath;
  const def = resources[path];
  if (!def) {
    return <p>Nothing lives at {pathname}. Pick a list from the menu.</p>;
  }
  if (parts.length <= 1) return <ListPage key={path} def={def} />;
  if (parts[1] === "new" && parts.length === 2) return <FormPage key={`${path}-new`} def={def} />;
  if (parts.length === 2) return <DetailPage key={`${path}-${parts[1]}`} def={def} id={parts[1]!} />;
  if (parts.length === 3 && parts[2] === "edit") {
    return <FormPage key={`${path}-${parts[1]}-edit`} def={def} id={parts[1]!} />;
  }
  return <p>Nothing lives at {pathname}.</p>;
}

function App() {
  const { pathname } = useLocation();
  const current = pathname.replace(/^\/ui\/?/, "").split("/")[0] || "openings";
  return (
    <DashboardShell
      brand={<span className="pf-brand app-brand">hiring</span>}
      navigation={
        <nav className="pf-sidebar-group" aria-label="Lists">
          {resourceOrder.map((p) => (
            <Link
              key={p}
              className="pf-sidebar-link"
              href={`/ui/${p}`}
              aria-current={current === p ? "page" : undefined}
            >
              {resources[p].plural}
            </Link>
          ))}
        </nav>
      }
      toolbar={<IdentityBar />}
    >
      <PageTransition transitionKey={pathname}>
        <Routes pathname={pathname} />
      </PageTransition>
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={themePersistence}>
      <MotionProvider level="full">
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </MotionProvider>
    </ThemeProvider>
  </StrictMode>,
);
