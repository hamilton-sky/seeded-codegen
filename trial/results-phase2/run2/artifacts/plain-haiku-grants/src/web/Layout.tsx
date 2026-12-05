import { AppBar, Box, Button, Container, Drawer, Stack, Toolbar, Typography, useMediaQuery } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link as RouterLink, Outlet } from 'react-router';
import { useSession } from './session.ts';
import { useThemeMode } from './theme.tsx';
import { SelectInput, TextInput } from './ui.tsx';

const LINKS: { path: string; label: string; to: string }[] = [
  { path: 'home', label: 'Dashboard', to: '/' },
  { path: 'organisations', label: 'Organisations', to: '/organisations' },
  { path: 'reviewers', label: 'Reviewers', to: '/reviewers' },
  { path: 'proposals', label: 'Applications', to: '/proposals' },
  { path: 'reviews', label: 'Reviews', to: '/reviews' },
];

function SessionBar() {
  const { userId, role, save } = useSession();
  const queryClient = useQueryClient();
  const [user, setUser] = useState(userId);
  const [chosenRole, setChosenRole] = useState(role);

  function submit(e: FormEvent) {
    e.preventDefault();
    save(user.trim(), chosenRole);
    void queryClient.invalidateQueries();
  }

  return (
    <Box component="form" onSubmit={submit} sx={{ px: 3, py: 2, borderBottom: 1, borderColor: 'divider' }}>
      <Stack direction="row" gap={2} alignItems="flex-end" flexWrap="wrap">
        <Box sx={{ width: { xs: '100%', sm: 220 } }}>
          <TextInput id="session-user" label="Signed in as" value={user} onChange={setUser} />
        </Box>
        <Box sx={{ width: { xs: '100%', sm: 180 } }}>
          <SelectInput
            id="session-role"
            label="Role"
            value={chosenRole}
            onChange={setChosenRole}
            emptyLabel="No role"
            options={[
              { value: 'chair', label: 'Chair' },
              { value: 'reviewer', label: 'Reviewer' },
            ]}
          />
        </Box>
        <Button type="submit" variant="outlined" data-testid="session-save" sx={{ mb: 2 }}>
          Sign in
        </Button>
        <Typography variant="body2" sx={{ mb: 2, color: 'text.secondary' }}>
          {userId ? `Acting as ${userId}${role ? ` (${role})` : ''}` : 'Nobody is signed in'}
        </Typography>
      </Stack>
    </Box>
  );
}

export function Layout() {
  const narrow = useMediaQuery('(max-width:767px)');
  const [menuOpen, setMenuOpen] = useState(false);
  const { mode, toggle } = useThemeMode();

  return (
    <Box>
      <AppBar position="static" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Toolbar sx={{ gap: 2, flexWrap: 'wrap' }}>
          <Typography variant="h6" component="span" sx={{ mr: 2 }}>
            Grant review panel
          </Typography>
          {narrow ? (
            <Button data-testid="nav-menu-button" onClick={() => setMenuOpen(true)}>
              Menu
            </Button>
          ) : (
            LINKS.map((l) => (
              <Button key={l.path} component={RouterLink} to={l.to} data-testid={`nav-${l.path}`}>
                {l.label}
              </Button>
            ))
          )}
          <Box sx={{ flexGrow: 1 }} />
          <Button data-testid="theme-toggle" onClick={toggle}>
            {mode === 'light' ? 'Dark mode' : 'Light mode'}
          </Button>
        </Toolbar>
      </AppBar>
      <Drawer open={menuOpen} onClose={() => setMenuOpen(false)}>
        <Stack sx={{ p: 2, minWidth: 220 }} gap={1}>
          {LINKS.map((l) => (
            <Button
              key={l.path}
              component={RouterLink}
              to={l.to}
              data-testid={`nav-${l.path}`}
              onClick={() => setMenuOpen(false)}
            >
              {l.label}
            </Button>
          ))}
        </Stack>
      </Drawer>
      <SessionBar />
      <Container maxWidth="lg" sx={{ py: 3 }}>
        <Outlet />
      </Container>
    </Box>
  );
}
