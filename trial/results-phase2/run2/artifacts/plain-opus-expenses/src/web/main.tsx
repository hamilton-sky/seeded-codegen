import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import "./styles.css";
import { ThemeProvider, useLocation, useSession } from "./lib/core.tsx";
import { Shell } from "./components/shell.tsx";
import { Alert, FadeIn } from "./components/ui.tsx";
import { CostCentreDetail, CostCentreForm, CostCentreList } from "./pages/cost-centres.tsx";
import { ExpenseDetail, ExpenseForm, ExpenseList } from "./pages/expenses.tsx";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5_000, refetchOnWindowFocus: false, retry: 1 },
  },
});

function NotFound() {
  return (
    <FadeIn>
      <Alert>There is no page here.</Alert>
    </FadeIn>
  );
}

function Routes() {
  const { path } = useLocation();
  const parts = path.split("/").filter(Boolean);
  const [res, id, sub] = parts;
  if (parts.length === 0) return <CostCentreList />;

  if (res === "cost-centres") {
    if (!id) return <CostCentreList />;
    if (id === "new" && !sub) return <CostCentreForm key="new" />;
    if (!sub) return <CostCentreDetail key={id} id={id} />;
    if (sub === "edit" && parts.length === 3) return <CostCentreForm key={`edit-${id}`} id={id} />;
  }
  if (res === "expenses") {
    if (!id) return <ExpenseList />;
    if (id === "new" && !sub) return <ExpenseForm key="new" />;
    if (!sub) return <ExpenseDetail key={id} id={id} />;
    if (sub === "edit" && parts.length === 3) return <ExpenseForm key={`edit-${id}`} id={id} />;
  }
  return <NotFound />;
}

/** Whoever is signed in sees different refusals: refetch everything when that changes. */
function SessionWatcher() {
  const session = useSession();
  const qc = useQueryClient();
  useEffect(() => {
    qc.invalidateQueries();
  }, [session, qc]);
  return null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <SessionWatcher />
        <Shell>
          <Routes />
        </Shell>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
