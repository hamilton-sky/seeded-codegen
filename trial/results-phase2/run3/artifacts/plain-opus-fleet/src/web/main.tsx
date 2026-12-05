import { StrictMode, useEffect, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { AppBar, Box, Button, Container, CssBaseline, IconButton, Toolbar, Tooltip, Typography } from "@mui/material";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import { create } from "zustand";
import { queryClient } from "./api";
import { clickHandler, useRoute } from "./router";
import { VanDetail, VanForm, VanList } from "./vans";
import { ReadingDetail, ReadingForm, ReadingList } from "./readings";
import { Page } from "./ui";
import "./app.css";

type Mode = "light" | "dark";
const KEY = "panel-frame-theme";

function initialMode(): Mode {
  const d = document.documentElement.dataset.theme;
  if (d === "light" || d === "dark") return d;
  try {
    const s = localStorage.getItem(KEY);
    if (s === "light" || s === "dark") return s;
  } catch {
    /* ignore */
  }
  return "dark";
}

const useThemeMode = create<{ mode: Mode; toggle: () => void }>((set) => ({
  mode: initialMode(),
  toggle: () =>
    set((s) => {
      const mode: Mode = s.mode === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(KEY, mode);
      } catch {
        /* ignore */
      }
      return { mode };
    }),
}));

function makeTheme(mode: Mode) {
  return createTheme({
    palette:
      mode === "dark"
        ? {
            mode,
            primary: { main: "#7cc4a4" },
            secondary: { main: "#e0b36a" },
            background: { default: "#101614", paper: "#18201d" },
          }
        : {
            mode,
            primary: { main: "#2c7a5a" },
            secondary: { main: "#a06a14" },
            background: { default: "#f4f6f5", paper: "#ffffff" },
          },
    shape: { borderRadius: 8 },
    typography: { fontSize: 13, button: { textTransform: "none", fontWeight: 600 } },
    components: {
      MuiButton: { defaultProps: { size: "small", disableElevation: true } },
      MuiTableCell: { styleOverrides: { root: { paddingTop: 6, paddingBottom: 6 } } },
      MuiButtonBase: { defaultProps: { disableRipple: false } },
    },
  });
}

function Routes() {
  const { path } = useRoute();
  const parts = path.split("/").filter(Boolean);
  const [res, id, extra] = parts;
  if (parts.length === 0) return <VanList />;
  if (res === "vans") {
    if (!id) return <VanList />;
    if (id === "new" && !extra) return <VanForm />;
    if (!extra) return <VanDetail id={id} />;
    if (extra === "edit" && parts.length === 3) return <VanForm id={id} />;
  }
  if (res === "readings") {
    if (!id) return <ReadingList />;
    if (id === "new" && !extra) return <ReadingForm />;
    if (!extra) return <ReadingDetail id={id} />;
    if (extra === "edit" && parts.length === 3) return <ReadingForm id={id} />;
  }
  return (
    <Page title="Not found">
      <Typography>There is no page here.</Typography>
    </Page>
  );
}

function NavButton({ to, testId, label, active }: { to: string; testId: string; label: string; active: boolean }) {
  return (
    <Button
      href={to}
      onClick={clickHandler(to)}
      data-testid={testId}
      color="inherit"
      sx={{ opacity: active ? 1 : 0.7, borderBottom: 2, borderColor: active ? "primary.main" : "transparent", borderRadius: 0 }}
    >
      {label}
    </Button>
  );
}

function App() {
  const { mode, toggle } = useThemeMode();
  const theme = useMemo(() => makeTheme(mode), [mode]);
  const { path } = useRoute();
  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
  }, [mode]);
  const section = path.split("/")[1] || "vans";

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AppBar position="sticky" color="default" elevation={0} sx={{ borderBottom: 1, borderColor: "divider" }}>
        <Toolbar variant="dense" sx={{ gap: 1, flexWrap: "wrap" }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mr: 2 }}>
            Fleet log
          </Typography>
          <Box component="nav" aria-label="Main" sx={{ display: "flex", gap: 0.5, flexGrow: 1 }}>
            <NavButton to="/ui/vans" testId="nav-vans" label="Vans" active={section === "vans"} />
            <NavButton to="/ui/readings" testId="nav-readings" label="Readings" active={section === "readings"} />
          </Box>
          <Tooltip title={mode === "dark" ? "Light theme" : "Dark theme"}>
            <IconButton onClick={toggle} aria-label="Toggle theme" size="small">
              <span aria-hidden="true">{mode === "dark" ? "☀" : "☾"}</span>
            </IconButton>
          </Tooltip>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" component="main" sx={{ py: 3 }}>
        <Routes />
      </Container>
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
