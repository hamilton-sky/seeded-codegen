import { useState } from "react";
import type { ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AppBar,
  Box,
  Button,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Drawer,
  IconButton,
  Stack,
  TextField,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { AppLink, navigate, useLocation } from "./router.tsx";
import { navOrder, resources } from "./resources.ts";
import { useSession } from "./session.ts";
import { useThemeMode } from "./theme.ts";

function NavLinks({ vertical, onNavigate }: { vertical: boolean; onNavigate?: () => void }) {
  const { path } = useLocation();
  return (
    <Box component="nav" aria-label="Main" sx={{ display: "flex", flexDirection: vertical ? "column" : "row", gap: vertical ? 0.5 : 0.5 }}>
      {navOrder.map((p) => {
        const active = path === `/${p}` || path.startsWith(`/${p}/`);
        return (
          <AppLink
            key={p}
            to={`/${p}`}
            testId={`nav-${p}`}
            onNavigate={onNavigate}
            sx={{
              px: 1.5,
              py: 0.75,
              borderRadius: 2,
              fontWeight: 600,
              color: active ? "primary.main" : "text.primary",
              bgcolor: active ? "action.selected" : "transparent",
              textDecoration: "none",
              transition: "background-color 160ms ease",
              "&:hover": { bgcolor: "action.hover", textDecoration: "none" },
            }}
          >
            {resources[p].plural}
          </AppLink>
        );
      })}
    </Box>
  );
}

function SignInDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const session = useSession();
  const qc = useQueryClient();
  const [userId, setUserId] = useState(session.userId ?? "");
  const [role, setRole] = useState(session.role ?? "");
  const apply = (next: () => void) => {
    next();
    onClose();
    void qc.invalidateQueries();
  };
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Who are you?</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField id="session-user" label="User name" value={userId} onChange={(e) => setUserId(e.target.value)} autoFocus />
          <TextField
            id="session-role"
            label="Role"
            select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
          >
            <option value="">Applicant (no role)</option>
            <option value="reviewer">Reviewer</option>
            <option value="chair">Panel chair</option>
          </TextField>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => apply(session.signOut)}>Sign out</Button>
        <Button
          variant="contained"
          disabled={!userId.trim()}
          onClick={() => apply(() => session.signIn(userId.trim(), role || null))}
        >
          Sign in
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const wide = useMediaQuery("(min-width:768px)", { noSsr: true });
  const [menuOpen, setMenuOpen] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const { mode, setMode } = useThemeMode();
  const session = useSession();

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default", color: "text.primary" }}>
      <AppBar
        position="sticky"
        color="inherit"
        elevation={0}
        sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper" }}
      >
        <Toolbar sx={{ gap: 1.5 }}>
          {!wide ? (
            <IconButton
              data-testid="nav-menu-button"
              aria-label="Open navigation"
              edge="start"
              onClick={() => setMenuOpen(true)}
            >
              <Box component="span" aria-hidden sx={{ fontSize: 22, lineHeight: 1 }}>
                ☰
              </Box>
            </IconButton>
          ) : null}
          <Typography
            variant="h6"
            component="a"
            href="/ui/"
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
            }}
            sx={{ color: "primary.main", textDecoration: "none", whiteSpace: "nowrap", mr: 1 }}
          >
            Grant panel
          </Typography>
          {wide ? <NavLinks vertical={false} /> : null}
          <Box sx={{ flex: 1 }} />
          <Tooltip title={mode === "light" ? "Dark theme" : "Light theme"}>
            <IconButton
              aria-label={mode === "light" ? "Use dark theme" : "Use light theme"}
              onClick={() => setMode(mode === "light" ? "dark" : "light")}
            >
              <Box component="span" aria-hidden sx={{ fontSize: 18, lineHeight: 1 }}>
                {mode === "light" ? "☾" : "☀"}
              </Box>
            </IconButton>
          </Tooltip>
          <Button variant="outlined" size="small" onClick={() => setSignInOpen(true)} sx={{ whiteSpace: "nowrap" }}>
            {session.userId ? `${session.userId}${session.role ? ` · ${session.role}` : ""}` : "Sign in"}
          </Button>
        </Toolbar>
      </AppBar>
      {!wide ? (
        <Drawer open={menuOpen} onClose={() => setMenuOpen(false)}>
          <Box sx={{ width: 250, p: 2 }}>
            <Typography variant="h6" sx={{ mb: 1 }}>
              Grant panel
            </Typography>
            <NavLinks vertical onNavigate={() => setMenuOpen(false)} />
          </Box>
        </Drawer>
      ) : null}
      {signInOpen ? <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} /> : null}
      <Container maxWidth="lg" sx={{ py: { xs: 3, sm: 4 } }}>
        {children}
      </Container>
    </Box>
  );
}
