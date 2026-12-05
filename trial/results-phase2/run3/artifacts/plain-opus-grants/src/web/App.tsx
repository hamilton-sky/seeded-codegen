import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import { useSession } from "./api.ts";
import { resourceByPath, resources } from "./resources.ts";
import { Link, linkProps, useRoute } from "./router.tsx";
import { useThemeMode } from "./theme.ts";
import { DetailPage } from "./pages/DetailPage.tsx";
import { FormPage } from "./pages/FormPage.tsx";
import { Home } from "./pages/Home.tsx";
import { ListPage } from "./pages/ListPage.tsx";

function SignIn() {
  const { userId, role, signIn } = useSession();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(userId ?? "");
  const [r, setR] = useState(role ?? "");
  return (
    <>
      <Button color="inherit" size="small" onClick={() => setOpen(true)} sx={{ textTransform: "none" }}>
        {userId ? `${userId}${role ? ` (${role})` : ""}` : "Sign in"}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Who are you?</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField id="signin-user" label="User name" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField
              id="signin-role"
              label="Role"
              select
              value={r}
              onChange={(e) => setR(e.target.value)}
              slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
            >
              <option value="">No role (applicant)</option>
              <option value="reviewer">reviewer</option>
              <option value="chair">chair</option>
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          {userId && (
            <Button
              color="warning"
              onClick={() => {
                signIn(null, null);
                setName("");
                setR("");
                setOpen(false);
              }}
            >
              Sign out
            </Button>
          )}
          <Button
            variant="contained"
            onClick={() => {
              signIn(name.trim() || null, r || null);
              setOpen(false);
            }}
          >
            Sign in
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

function Page() {
  const path = useRoute((s) => s.path);
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return <Home />;
  const def = resourceByPath[parts[0]];
  if (!def)
    return (
      <Box>
        <Typography variant="h5" component="h1">
          Page not found
        </Typography>
        <Link to="/">Go to the dashboard</Link>
      </Box>
    );
  if (parts.length === 1) return <ListPage key={def.path} def={def} />;
  if (parts[1] === "new") return <FormPage key={`${def.path}-new`} def={def} />;
  if (parts.length === 2) return <DetailPage key={`${def.path}-${parts[1]}`} def={def} id={parts[1]} />;
  return <FormPage key={`${def.path}-${parts[1]}-edit`} def={def} id={parts[1]} />;
}

export function App() {
  const path = useRoute((s) => s.path);
  const section = path.split("/")[1] ?? "";
  const { mode, toggle } = useThemeMode();
  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default", color: "text.primary" }}>
      <AppBar position="sticky" color="default" elevation={0} sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper" }}>
        <Toolbar sx={{ flexWrap: "wrap", gap: 1, py: 1 }}>
          <Typography component="a" {...linkProps("/")} variant="h6" sx={{ fontFamily: "Georgia, serif", mr: 2, color: "inherit", textDecoration: "none" }}>
            Grant panel
          </Typography>
          <Box component="nav" aria-label="Main" sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, flexGrow: 1 }}>
            {resources.map((r) => (
              <Button
                key={r.path}
                data-testid={`nav-${r.path}`}
                size="small"
                color={section === r.path ? "primary" : "inherit"}
                variant={section === r.path ? "outlined" : "text"}
                {...linkProps(`/${r.path}`)}
              >
                {r.title}
              </Button>
            ))}
          </Box>
          <SignIn />
          <IconButton onClick={toggle} aria-label={`Switch to ${mode === "dark" ? "light" : "dark"} theme`} size="small">
            <span aria-hidden="true">{mode === "dark" ? "☀" : "☾"}</span>
          </IconButton>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: { xs: 3, md: 5 } }} component="main">
        <AnimatePresence mode="wait">
          <motion.div key={path} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            <Page />
          </motion.div>
        </AnimatePresence>
      </Container>
    </Box>
  );
}
