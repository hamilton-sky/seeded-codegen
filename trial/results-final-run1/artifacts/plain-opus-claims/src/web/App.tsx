import { useMemo } from "react";
import { motion } from "motion/react";
import {
  AppBar,
  Box,
  Button,
  Container,
  CssBaseline,
  IconButton,
  Stack,
  TextField,
  ThemeProvider,
  Toolbar,
  Tooltip,
  Typography,
} from "@mui/material";
import { ROLES } from "../shared/roles.ts";
import { DetailPage } from "./DetailPage.tsx";
import { FormPage } from "./FormPage.tsx";
import { ListPage } from "./ListPage.tsx";
import { RESOURCES, RESOURCE_ORDER, isResourcePath } from "./resources.ts";
import { href, navigate, useLocation } from "./router.tsx";
import { useIdentity, useThemeMode } from "./stores.ts";
import { makeTheme } from "./theme.ts";

function Routes({ path }: { path: string }) {
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return <ListPage def={RESOURCES.policies} />;
  const [res, id, sub] = parts;
  if (!isResourcePath(res) || parts.length > 3) return <NotFound />;
  const def = RESOURCES[res];
  if (!id) return <ListPage def={def} />;
  if (id === "new" && !sub) return <FormPage def={def} />;
  if (!sub) return <DetailPage def={def} id={id} />;
  if (sub === "edit" && def.canEdit) return <FormPage def={def} id={id} />;
  return <NotFound />;
}

function NotFound() {
  return (
    <Box sx={{ py: 6, textAlign: "center" }}>
      <Typography variant="h5" component="h1" gutterBottom>
        Nothing filed under this address
      </Typography>
      <Button onClick={() => navigate("/")}>Back to policies</Button>
    </Box>
  );
}

function WhoAmI() {
  const userId = useIdentity((s) => s.userId);
  const role = useIdentity((s) => s.role);
  const set = useIdentity((s) => s.set);
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
      <TextField
        id="whoami-user"
        size="small"
        label="Signed in as"
        value={userId}
        onChange={(e) => set({ userId: e.target.value })}
        sx={{ width: 140 }}
        slotProps={{ inputLabel: { shrink: true } }}
      />
      <TextField
        id="whoami-role"
        select
        size="small"
        label="Staff role"
        value={role}
        onChange={(e) => set({ role: e.target.value })}
        sx={{ width: 130 }}
        slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
      >
        <option value="">customer</option>
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </TextField>
    </Stack>
  );
}

export function App() {
  const mode = useThemeMode((s) => s.mode);
  const toggle = useThemeMode((s) => s.toggle);
  const theme = useMemo(() => makeTheme(mode), [mode]);
  const loc = useLocation();
  const section = loc.path.split("/").filter(Boolean)[0] ?? "policies";

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline enableColorScheme />
      <AppBar position="sticky" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper" }}>
        <Toolbar sx={{ gap: 2, flexWrap: "wrap", py: 1 }}>
          <Typography
            component="a"
            href={href("/")}
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
            }}
            variant="h6"
            sx={{ fontFamily: "Georgia, serif", color: "primary.main", textDecoration: "none", mr: 1 }}
          >
            Claims office
          </Typography>
          <Stack direction="row" component="nav" aria-label="Sections" spacing={0.5} sx={{ flex: 1, flexWrap: "wrap" }}>
            {RESOURCE_ORDER.map((p) => (
              <Button
                key={p}
                href={href(`/${p}`)}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(`/${p}`);
                }}
                color={section === p ? "primary" : "inherit"}
                variant={section === p ? "contained" : "text"}
                size="small"
              >
                {RESOURCES[p].title}
              </Button>
            ))}
          </Stack>
          <WhoAmI />
          <Tooltip title={mode === "dark" ? "Use the light theme" : "Use the dark theme"}>
            <IconButton onClick={toggle} aria-label="Toggle theme" size="small">
              <span aria-hidden="true" style={{ fontSize: 18, lineHeight: 1 }}>
                {mode === "dark" ? "☀" : "☾"}
              </span>
            </IconButton>
          </Tooltip>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" component="main" sx={{ py: 4 }}>
        <motion.div
          key={loc.path}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
          <Routes key={loc.path} path={loc.path} />
        </motion.div>
      </Container>
    </ThemeProvider>
  );
}
