import { StrictMode, useEffect, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Alert, CssBaseline, ThemeProvider } from "@mui/material";
import { MotionConfig, motion } from "motion/react";
import { DetailPage } from "./DetailPage.tsx";
import { FormPage } from "./FormPage.tsx";
import { HomePage } from "./HomePage.tsx";
import { Layout } from "./Layout.tsx";
import { ListPage } from "./ListPage.tsx";
import { useLocation } from "./router.tsx";
import { isResourcePath, resources } from "./resources.ts";
import { applyMode, makeTheme, useThemeMode } from "./theme.ts";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 },
    mutations: { retry: false },
  },
});

function Page() {
  const { path } = useLocation();
  const parts = path.split("/").filter(Boolean).map((p) => decodeURIComponent(p));
  if (parts.length === 0) return <HomePage />;
  const [resource, second, third] = parts;
  if (!resource || !isResourcePath(resource) || parts.length > 3) {
    return <Alert severity="warning">There is no page here.</Alert>;
  }
  const def = resources[resource];
  if (parts.length === 1) return <ListPage key={resource} def={def} />;
  if (second === "new" && parts.length === 2) return <FormPage key={`${resource}-new`} def={def} />;
  if (parts.length === 2 && second) return <DetailPage key={`${resource}-${second}`} def={def} id={second} />;
  if (third === "edit" && second) return <FormPage key={`${resource}-${second}-edit`} def={def} id={second} />;
  return <Alert severity="warning">There is no page here.</Alert>;
}

function App() {
  const mode = useThemeMode((s) => s.mode);
  const theme = useMemo(() => makeTheme(mode), [mode]);
  const { path } = useLocation();
  useEffect(() => applyMode(mode), [mode]);
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <MotionConfig reducedMotion="user">
        <Layout>
          <motion.div
            key={path}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
          >
            <Page />
          </motion.div>
        </Layout>
      </MotionConfig>
    </ThemeProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
