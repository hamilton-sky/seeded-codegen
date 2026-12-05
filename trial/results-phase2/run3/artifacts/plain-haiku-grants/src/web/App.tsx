import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AppBar, Alert, Box, Button, Container, Drawer, Link, Stack, TextField, Toolbar, Typography, useMediaQuery } from "@mui/material";
import { useThemeMode } from "./theme.tsx";
import { useIdentity } from "./lib/identity.ts";
import { linkProps, useRoute } from "./lib/router.ts";
import { RESOURCES } from "./lib/resources.ts";
import { Home } from "./pages/Home.tsx";
import { ResourceList } from "./pages/ResourceList.tsx";
import { ResourceDetail } from "./pages/ResourceDetail.tsx";
import { ResourceForm } from "./pages/ResourceForm.tsx";

function renderPage(pathname: string): ReactNode {
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length === 0) return <Home />;
  if (!Object.hasOwn(RESOURCES, parts[0])) return <Alert severity="warning">Nothing lives at this address.</Alert>;
  const def = RESOURCES[parts[0]];
  if (parts.length === 1) return <ResourceList def={def} />;
  if (parts.length === 2 && parts[1] === "new") return <ResourceForm def={def} />;
  if (parts.length === 2) return <ResourceDetail def={def} id={parts[1]} />;
  if (parts.length === 3 && parts[2] === "edit") return <ResourceForm def={def} id={parts[1]} />;
  return <Alert severity="warning">Nothing lives at this address.</Alert>;
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <>
      {Object.values(RESOURCES).map((def) => {
        const props = linkProps(`/${def.path}`);
        return (
          <Button
            key={def.path}
            color="inherit"
            data-testid={`nav-${def.path}`}
            href={props.href}
            onClick={(event) => {
              props.onClick(event);
              onNavigate?.();
            }}
          >
            {def.plural}
          </Button>
        );
      })}
    </>
  );
}

// Who the UI acts as: a user name and, if they have one, a role.
function IdentityBar() {
  const qc = useQueryClient();
  const { userName, role, signIn, signOut } = useIdentity();
  const [draftName, setDraftName] = useState(userName);
  const [draftRole, setDraftRole] = useState(role);

  const onSignIn = () => {
    const name = draftName.trim();
    if (!name) return;
    signIn(name, draftRole);
    void qc.invalidateQueries();
  };

  const onSignOut = () => {
    signOut();
    setDraftName("");
    setDraftRole("");
    void qc.invalidateQueries();
  };

  return (
    <Stack direction="row" gap={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
      <TextField
        id="identity-user"
        size="small"
        label="User name"
        value={draftName}
        onChange={(e) => setDraftName(e.target.value)}
      />
      <TextField
        id="identity-role"
        size="small"
        select
        label="Role"
        value={draftRole}
        onChange={(e) => setDraftRole(e.target.value)}
        SelectProps={{ native: true }}
        sx={{ minWidth: 130 }}
      >
        <option value="">None</option>
        <option value="chair">Chair</option>
        <option value="reviewer">Reviewer</option>
      </TextField>
      <Button variant="outlined" onClick={onSignIn}>
        Sign in
      </Button>
      <Button variant="text" onClick={onSignOut}>
        Sign out
      </Button>
      <Typography variant="body2" color="text.secondary">
        {userName ? `Signed in as ${userName}${role ? ` (${role})` : ""}` : "Not signed in"}
      </Typography>
    </Stack>
  );
}

export function App() {
  const route = useRoute();
  const narrow = useMediaQuery("(max-width: 767.95px)");
  const [menuOpen, setMenuOpen] = useState(false);
  const { mode, setMode } = useThemeMode();

  return (
    <Box sx={{ minHeight: "100vh" }}>
      <AppBar position="sticky" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: "divider" }}>
        <Toolbar sx={{ gap: 2, flexWrap: "wrap", py: 1 }}>
          <Link {...linkProps("/")} underline="none" color="inherit" sx={{ mr: 1 }}>
            <Typography variant="h6" component="span">
              Grant review panel
            </Typography>
          </Link>
          {narrow ? (
            <>
              <Button color="inherit" data-testid="nav-menu-button" onClick={() => setMenuOpen(true)}>
                Menu
              </Button>
              <Drawer anchor="left" open={menuOpen} onClose={() => setMenuOpen(false)}>
                <Stack sx={{ p: 2, gap: 1, minWidth: 200 }}>
                  <NavLinks onNavigate={() => setMenuOpen(false)} />
                </Stack>
              </Drawer>
            </>
          ) : (
            <Stack direction="row" gap={1}>
              <NavLinks />
            </Stack>
          )}
          <Box sx={{ flex: 1 }} />
          <Button variant="text" onClick={() => setMode(mode === "light" ? "dark" : "light")}>
            {mode === "light" ? "Dark theme" : "Light theme"}
          </Button>
        </Toolbar>
        <Toolbar sx={{ gap: 2, flexWrap: "wrap", pb: 1.5 }}>
          <IdentityBar />
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 3 }}>
        <Box key={route.pathname}>{renderPage(route.pathname)}</Box>
      </Container>
    </Box>
  );
}
