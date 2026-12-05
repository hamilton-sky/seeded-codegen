import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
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
  Stack,
  Toolbar,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { getIdentity, setIdentity } from "./api.ts";
import { useLocation, navProps } from "./router.tsx";
import { useThemeMode } from "./theme.tsx";
import { HomePage } from "./HomePage.tsx";
import { ListPage } from "./ListPage.tsx";
import { DetailPage } from "./DetailPage.tsx";
import { FormPage } from "./FormPage.tsx";
import { RESOURCES, RESOURCE_LIST, type ResourceDef } from "./resources.ts";
import { TextControl, SelectControl } from "./controls.tsx";

/** The page for a client route: /ui/, /ui/<path>, /ui/<path>/new, /ui/<path>/<id>, /ui/<path>/<id>/edit. */
function routeFor(pathname: string): ReactNode {
  const parts = pathname
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter(Boolean)
    .map((part) => decodeURIComponent(part));
  if (parts.length === 0) return <HomePage />;
  const def: ResourceDef | undefined = Object.prototype.hasOwnProperty.call(RESOURCES, parts[0])
    ? RESOURCES[parts[0] as keyof typeof RESOURCES]
    : undefined;
  if (!def) return <Typography>This page does not exist.</Typography>;
  if (parts.length === 1) return <ListPage def={def} />;
  if (parts.length === 2 && parts[1] === "new") return <FormPage def={def} />;
  if (parts.length === 2) return <DetailPage def={def} id={parts[1]} />;
  if (parts.length === 3 && parts[2] === "edit") return <FormPage def={def} id={parts[1]} />;
  return <Typography>This page does not exist.</Typography>;
}

function SignInDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const current = getIdentity();
  const [userId, setUserId] = useState(current.userId ?? "");
  const [role, setRole] = useState(current.role ?? "");

  const save = () => {
    setIdentity(userId.trim(), role);
    queryClient.invalidateQueries();
    onClose();
  };
  const signOut = () => {
    setIdentity("", "");
    setUserId("");
    setRole("");
    queryClient.invalidateQueries();
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Sign in</DialogTitle>
      <DialogContent>
        <Stack gap={2} sx={{ pt: 1 }}>
          <TextControl id="signin-user" label="User name" value={userId} onChange={setUserId} />
          <SelectControl
            id="signin-role"
            label="Role"
            value={role}
            onChange={setRole}
            options={[
              { value: "chair", label: "Panel chair" },
              { value: "reviewer", label: "Reviewer" },
            ]}
            anyLabel="No role"
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={signOut} data-testid="signin-signout">
          Sign out
        </Button>
        <Button variant="contained" onClick={save} data-testid="signin-save">
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function App() {
  const { pathname } = useLocation();
  const wide = useMediaQuery("(min-width:768px)");
  const { mode, toggle } = useThemeMode();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const identity = getIdentity();

  const links = RESOURCE_LIST.map((def) => (
    <Button key={def.path} color="inherit" data-testid={`nav-${def.path}`} {...navProps(`/ui/${def.path}`)}>
      {def.title}
    </Button>
  ));

  return (
    <Box sx={{ minHeight: "100vh" }}>
      <AppBar position="sticky" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: "divider" }}>
        <Toolbar sx={{ gap: 2, flexWrap: "wrap" }}>
          <Typography variant="h6" component="a" {...navProps("/ui/")} sx={{ color: "inherit", textDecoration: "none", mr: 1 }}>
            Grant review panel
          </Typography>
          {wide ? (
            <Stack direction="row" gap={0.5}>
              {links}
            </Stack>
          ) : (
            <Button color="inherit" data-testid="nav-menu-button" onClick={() => setMenuOpen(true)}>
              Menu
            </Button>
          )}
          <Box sx={{ flexGrow: 1 }} />
          <Button color="inherit" data-testid="theme-toggle" onClick={toggle}>
            {mode === "light" ? "Dark theme" : "Light theme"}
          </Button>
          <Button color="inherit" data-testid="signin-open" onClick={() => setSignInOpen(true)}>
            {identity.userId ? `${identity.userId}${identity.role ? ` (${identity.role})` : ""}` : "Sign in"}
          </Button>
        </Toolbar>
      </AppBar>

      {!wide && (
        <Drawer open={menuOpen} onClose={() => setMenuOpen(false)}>
          <Stack gap={1} sx={{ p: 2, minWidth: 220 }} onClick={() => setMenuOpen(false)}>
            {links}
          </Stack>
        </Drawer>
      )}

      <Container maxWidth="lg" sx={{ py: 3 }}>
        <motion.div
          key={pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: "easeOut" }}
        >
          {routeFor(pathname)}
        </motion.div>
      </Container>

      <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} />
    </Box>
  );
}
