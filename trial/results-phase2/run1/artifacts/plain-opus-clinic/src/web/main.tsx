import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { ThemeProvider } from "@mui/material/styles";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import CssBaseline from "@mui/material/CssBaseline";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import { MotionConfig, motion } from "motion/react";
import "./app.css";
import { DetailPage, FormPage, ListPage } from "./pages.tsx";
import { RESOURCE_ORDER, SPECS } from "./resources.ts";
import type { ResPath } from "./resources.ts";
import { navigate, useUrl } from "./router.tsx";
import { useSession, useThemeMode } from "./stores.ts";
import { oceanTheme } from "./theme.ts";
import { SelectControl, TextControl } from "./ui.tsx";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, staleTime: 2_000 },
    mutations: { retry: false },
  },
});

function SignIn() {
  const { userId, role, signIn, signOut } = useSession();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(userId);
  const [draftRole, setDraftRole] = useState(role);
  const submit = () => {
    if (name.trim()) signIn(name.trim(), draftRole);
    else signOut();
    setOpen(false);
    void qc.invalidateQueries();
  };
  return (
    <>
      <Button
        color="inherit"
        onClick={() => {
          setName(userId);
          setDraftRole(role);
          setOpen(true);
        }}
      >
        {userId ? `${userId}${role ? ` · ${role}` : ""}` : "Sign in"}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Who is at the desk?</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextControl id="signin-user" label="User name" value={name} onChange={setName} />
            <SelectControl
              id="signin-role"
              label="Role"
              value={draftRole}
              onChange={setDraftRole}
              options={["reception", "practitioner", "manager"].map((r) => ({ value: r, text: r }))}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          {userId ? (
            <Button
              color="error"
              onClick={() => {
                signOut();
                setOpen(false);
                void qc.invalidateQueries();
              }}
            >
              Sign out
            </Button>
          ) : null}
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={submit}>
            Sign in
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

function Routes({ path }: { path: string }) {
  const segs = path
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter(Boolean)
    .map((s) => decodeURIComponent(s));
  const res = segs[0] ?? RESOURCE_ORDER[0];
  if (!Object.hasOwn(SPECS, res)) {
    return (
      <Typography variant="h6" sx={{ py: 4 }}>
        Page not found.
      </Typography>
    );
  }
  const spec = SPECS[res as ResPath];
  if (segs.length <= 1) return <ListPage spec={spec} />;
  if (segs.length === 2 && segs[1] === "new") return <FormPage spec={spec} />;
  if (segs.length === 2) return <DetailPage spec={spec} id={segs[1]} />;
  if (segs.length === 3 && segs[2] === "edit") return <FormPage spec={spec} id={segs[1]} />;
  return (
    <Typography variant="h6" sx={{ py: 4 }}>
      Page not found.
    </Typography>
  );
}

function Shell() {
  const { path } = useUrl();
  const { mode, toggle } = useThemeMode();
  const current = path.replace(/^\/ui\/?/, "").split("/")[0] || RESOURCE_ORDER[0];
  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default" }}>
      <AppBar position="sticky" elevation={0} color="primary">
        <Toolbar sx={{ gap: 1, flexWrap: "wrap", py: { xs: 1, md: 0 } }}>
          <Typography variant="h6" component="div" sx={{ fontWeight: 700, mr: 2 }}>
            Clinic
          </Typography>
          <Box component="nav" aria-label="Main" sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", flexGrow: 1 }}>
            {RESOURCE_ORDER.map((p) => (
              <Button
                key={p}
                href={`/ui/${p}`}
                data-testid={`nav-${p}`}
                color="inherit"
                aria-current={current === p ? "page" : undefined}
                sx={{
                  borderBottom: 2,
                  borderColor: current === p ? "currentColor" : "transparent",
                  borderRadius: 0,
                }}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                  e.preventDefault();
                  navigate(`/ui/${p}`);
                }}
              >
                {SPECS[p].plural}
              </Button>
            ))}
          </Box>
          <Button color="inherit" onClick={toggle} aria-label="Toggle light and dark theme">
            {mode === "dark" ? "☀ Light" : "☾ Dark"}
          </Button>
          <SignIn />
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 4 }}>
        <motion.div
          key={path}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: "easeOut" }}
        >
          <Routes path={path} />
        </motion.div>
      </Container>
    </Box>
  );
}

function Root() {
  const mode = useThemeMode((s) => s.mode);
  const theme = useMemo(() => oceanTheme(mode), [mode]);
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <MotionConfig reducedMotion="user">
        <Shell />
      </MotionConfig>
    </ThemeProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Root />
    </QueryClientProvider>
  </StrictMode>,
);
