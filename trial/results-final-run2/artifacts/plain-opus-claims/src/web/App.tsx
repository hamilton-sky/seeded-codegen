import { useMemo, useState } from "react";
import type { FormEvent, MouseEvent, ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { Alert, AppBar, Box, Button, Chip, Container, CssBaseline, IconButton, Stack, Toolbar, Typography } from "@mui/material";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import { ROLES } from "../shared/common.ts";
import { Label, NativeDialog, NativeInput, NativeSelect } from "./components.tsx";
import { DetailPage, EditPage, ListPage, NewPage } from "./pages.tsx";
import { navigate, useLocation } from "./router.tsx";
import { RESOURCES, RESOURCE_ORDER, isResourceKey } from "./resources.ts";
import { useSessionStore, useThemeStore } from "./stores.ts";
import type { ThemeMode } from "./stores.ts";

function buildTheme(mode: ThemeMode) {
  const light = mode === "light";
  return createTheme({
    palette: {
      mode,
      primary: { main: light ? "#35577d" : "#8fb3dd" },
      secondary: { main: light ? "#8a5a2b" : "#d9b38c" },
      background: { default: light ? "#f5f0e6" : "#151412", paper: light ? "#fffcf5" : "#1e1c19" },
      text: light
        ? { primary: "#2d2a26", secondary: "#6b645a" }
        : { primary: "#ece6dc", secondary: "#a89f92" },
      divider: light ? "rgba(60, 50, 40, 0.16)" : "rgba(236, 230, 220, 0.14)",
    },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
      h4: { fontFamily: 'Georgia, "Iowan Old Style", "Times New Roman", serif', fontWeight: 600 },
      h5: { fontFamily: 'Georgia, "Iowan Old Style", "Times New Roman", serif', fontWeight: 600 },
      h6: { fontFamily: 'Georgia, "Iowan Old Style", "Times New Roman", serif', fontWeight: 600 },
    },
    components: {
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: { root: { textTransform: "none", fontWeight: 600 } },
      },
      MuiPaper: {
        defaultProps: { elevation: 0 },
        styleOverrides: {
          root: {
            backgroundImage: "none",
            border: `1px solid ${light ? "rgba(60, 50, 40, 0.14)" : "rgba(236, 230, 220, 0.12)"}`,
            boxShadow: "var(--pf-shadow)",
          },
        },
      },
      MuiTableCell: {
        styleOverrides: { head: { fontWeight: 700, whiteSpace: "nowrap" } },
      },
    },
  });
}

function SessionControl() {
  const qc = useQueryClient();
  const { userId, role, signIn, signOut } = useSessionStore();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(userId ?? "");
  const [newRole, setNewRole] = useState(role ?? "");
  const [error, setError] = useState<string | null>(null);

  const done = () => {
    setOpen(false);
    setError(null);
    void qc.resetQueries();
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Enter a user name");
      return;
    }
    signIn(name.trim(), newRole || null);
    done();
  };

  return (
    <>
      <Chip
        variant="outlined"
        label={userId ? `${userId}${role ? ` · ${role}` : " · customer"}` : "Nobody signed in"}
        onClick={() => {
          setName(userId ?? "");
          setNewRole(role ?? "");
          setOpen(true);
        }}
        sx={{ cursor: "pointer" }}
      />
      <NativeDialog open={open} onClose={() => setOpen(false)}>
        {open && (
          <Box component="form" onSubmit={onSubmit} sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <Typography variant="h6">Who are you?</Typography>
            <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
              <Label htmlFor="session-user">User name</Label>
              <NativeInput id="session-user" type="text" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </Box>
            <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
              <Label htmlFor="session-role">Staff role</Label>
              <NativeSelect id="session-role" value={newRole} onChange={(e) => setNewRole(e.target.value)}>
                <option value="">customer (no role)</option>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </NativeSelect>
            </Box>
            {error && <Alert severity="warning">{error}</Alert>}
            <Stack direction="row" spacing={1} justifyContent="flex-end">
              {userId && (
                <Button
                  color="error"
                  onClick={() => {
                    signOut();
                    done();
                  }}
                >
                  Sign out
                </Button>
              )}
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" variant="contained">
                Sign in
              </Button>
            </Stack>
          </Box>
        )}
      </NativeDialog>
    </>
  );
}

function Layout({ current, children }: { current: string; children: ReactNode }) {
  const mode = useThemeStore((s) => s.mode);
  const toggle = useThemeStore((s) => s.toggle);
  return (
    <>
      <AppBar position="sticky" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper" }}>
        <Toolbar sx={{ gap: 2, flexWrap: "wrap" }}>
          <Typography
            variant="h6"
            component="a"
            href="/ui/"
            onClick={(e: MouseEvent) => {
              e.preventDefault();
              navigate("/");
            }}
            sx={{ fontFamily: "Georgia, serif", color: "text.primary", textDecoration: "none", mr: 2 }}
          >
            Claims office
          </Typography>
          <Box component="nav" sx={{ display: "flex", gap: 0.5, flexGrow: 1 }}>
            {RESOURCE_ORDER.map((key) => (
              <Button
                key={key}
                href={`/ui/${key}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(`/${key}`);
                }}
                color={current === key ? "primary" : "inherit"}
                sx={{ fontWeight: current === key ? 700 : 500, opacity: current === key ? 1 : 0.8 }}
              >
                {RESOURCES[key].plural}
              </Button>
            ))}
          </Box>
          <SessionControl />
          <IconButton aria-label={mode === "dark" ? "Use light theme" : "Use dark theme"} onClick={toggle} size="small">
            <span aria-hidden="true" style={{ fontSize: 18, lineHeight: 1 }}>
              {mode === "dark" ? "☀" : "☾"}
            </span>
          </IconButton>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 4 }}>
        {children}
      </Container>
    </>
  );
}

function Routes() {
  const { path } = useLocation();
  const segs = path.split("/").filter(Boolean);
  const key = segs.length === 0 ? "policies" : segs[0];
  let page: ReactNode;
  if (!isResourceKey(key) || segs.length > 3) {
    page = <Alert severity="warning">There is no page at this address.</Alert>;
  } else {
    const def = RESOURCES[key];
    const id = segs[1];
    if (!id) page = <ListPage key={def.key} def={def} />;
    else if (id === "new" && segs.length === 2) page = <NewPage key={def.key} def={def} />;
    else if (segs.length === 2) page = <DetailPage key={`${def.key}:${id}`} def={def} id={id} />;
    else if (segs[2] === "edit" && def.canEdit) page = <EditPage key={`${def.key}:${id}:edit`} def={def} id={id} />;
    else page = <Alert severity="warning">There is no page at this address.</Alert>;
  }
  return (
    <Layout current={key ?? ""}>
      <motion.div
        key={path}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: "easeOut" }}
      >
        {page}
      </motion.div>
    </Layout>
  );
}

export function App() {
  const mode = useThemeStore((s) => s.mode);
  const theme = useMemo(() => buildTheme(mode), [mode]);
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Routes />
    </ThemeProvider>
  );
}
