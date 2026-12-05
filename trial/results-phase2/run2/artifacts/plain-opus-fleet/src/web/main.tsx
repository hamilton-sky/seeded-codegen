import { StrictMode, useEffect, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import CssBaseline from "@mui/material/CssBaseline";
import IconButton from "@mui/material/IconButton";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import { linkClick, navigate, queryClient, useLocation, useThemeStore, type ThemeMode } from "./lib";
import { ErrorAlert } from "./ui";
import { VanDetail, VanForm, VanList } from "./vans";
import { ReadingDetail, ReadingForm, ReadingList } from "./readings";
import "./styles.css";

function makeTheme(mode: ThemeMode) {
  const dark = mode === "dark";
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? "#6cc4a1" : "#1f7a5a" },
      secondary: { main: dark ? "#f0b66b" : "#a35f10" },
      background: dark ? { default: "#0f1416", paper: "#161d20" } : { default: "#f5f6f7", paper: "#ffffff" },
      divider: dark ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.1)",
    },
    shape: { borderRadius: 8 },
    typography: { fontSize: 13, h5: { fontSize: "1.3rem" }, h6: { fontSize: "1.05rem" } },
    spacing: 7,
    components: {
      MuiButton: { defaultProps: { size: "small", disableElevation: true }, styleOverrides: { root: { textTransform: "none" } } },
      MuiTextField: { defaultProps: { size: "small" } },
      MuiTable: { defaultProps: { size: "small" } },
      MuiTableRow: { styleOverrides: { root: { transition: "background-color 120ms ease" } } },
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    },
  });
}

function Routes() {
  const { path, search } = useLocation();
  const parts = path.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const [res, id, extra] = parts;
  let page: React.ReactNode;
  if (parts.length === 0) page = <VanList search={search} />;
  else if (res === "vans") {
    if (!id) page = <VanList search={search} />;
    else if (id === "new" && !extra) page = <VanForm />;
    else if (extra === "edit" && parts.length === 3) page = <VanForm id={id} />;
    else if (!extra) page = <VanDetail id={id} />;
  } else if (res === "readings") {
    if (!id) page = <ReadingList search={search} />;
    else if (id === "new" && !extra) page = <ReadingForm search={search} />;
    else if (extra === "edit" && parts.length === 3) page = <ReadingForm id={id} search={search} />;
    else if (!extra) page = <ReadingDetail id={id} />;
  }
  if (page === undefined) page = <ErrorAlert testId="home-alert" message="There is no such page." />;
  return <div key={path}>{page}</div>;
}

function NavLink({ to, label, testId, active }: { to: string; label: string; testId: string; active: boolean }) {
  return (
    <Button
      href={to}
      data-testid={testId}
      onClick={(e) => linkClick(e, to)}
      color="inherit"
      aria-current={active ? "page" : undefined}
      sx={{ opacity: active ? 1 : 0.7, borderBottom: 2, borderColor: active ? "primary.main" : "transparent", borderRadius: 0 }}
    >
      {label}
    </Button>
  );
}

function App() {
  const mode = useThemeStore((s) => s.mode);
  const toggle = useThemeStore((s) => s.toggle);
  const theme = useMemo(() => makeTheme(mode), [mode]);
  const { path } = useLocation();
  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
    document.documentElement.style.background = "";
  }, [mode]);
  const onReadings = path.startsWith("/ui/readings");
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AppBar position="sticky" elevation={0} color="default" sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper" }}>
        <Toolbar variant="dense" sx={{ gap: 1 }}>
          <Typography
            component="a"
            href="/ui/"
            onClick={(e: React.MouseEvent<HTMLElement>) => linkClick(e, "/ui/")}
            sx={{ fontWeight: 700, mr: 2, color: "inherit", textDecoration: "none", whiteSpace: "nowrap" }}
          >
            Fleet log
          </Typography>
          <Box component="nav" aria-label="Main" sx={{ display: "flex", gap: 0.5, flex: 1 }}>
            <NavLink to="/ui/vans" label="Vans" testId="nav-vans" active={!onReadings} />
            <NavLink to="/ui/readings" label="Readings" testId="nav-readings" active={onReadings} />
          </Box>
          <Tooltip title={mode === "dark" ? "Light theme" : "Dark theme"}>
            <IconButton size="small" onClick={toggle} aria-label="Toggle theme">
              <span aria-hidden="true" style={{ fontSize: 16, lineHeight: 1 }}>
                {mode === "dark" ? "☀" : "☾"}
              </span>
            </IconButton>
          </Tooltip>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 2 }}>
        <Routes />
      </Container>
    </ThemeProvider>
  );
}

if (window.location.pathname === "/ui" || window.location.pathname === "/") navigate("/ui/", true);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
