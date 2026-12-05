import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Alert, AppBar, Box, Button, Toolbar, Typography } from '@mui/material';
import { DetailPage, FormPage, ListPage } from './pages.tsx';
import { linkTo, useLocation } from './router.ts';
import { useSignIn } from './stores.ts';
import { fieldSx, useThemeMode } from './theme.tsx';
import { RESOURCES, type Path, type Resource } from './resources.ts';

const ROLES = ['reception', 'practitioner', 'manager'];

// Lets the desk say who it is acting as; the server checks every change against it.
function SignInBar() {
  const userId = useSignIn((s) => s.userId);
  const role = useSignIn((s) => s.role);
  const signIn = useSignIn((s) => s.signIn);
  const [name, setName] = useState(userId);
  const [pick, setPick] = useState(role);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    signIn(name.trim(), pick);
  };

  return (
    <Box
      component="form"
      onSubmit={submit}
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 2,
        alignItems: 'flex-end',
        mb: 3,
        p: 2,
        borderRadius: 2,
        bgcolor: 'background.paper',
        border: '1px solid',
        borderColor: 'divider',
      }}
    >
      <Box sx={{ display: 'grid', gap: 0.5 }}>
        <Typography component="label" htmlFor="signin-user" variant="body2" sx={{ fontWeight: 600 }}>
          User name
        </Typography>
        <Box
          component="input"
          id="signin-user"
          data-testid="signin-user"
          value={name}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
          sx={fieldSx}
        />
      </Box>
      <Box sx={{ display: 'grid', gap: 0.5 }}>
        <Typography component="label" htmlFor="signin-role" variant="body2" sx={{ fontWeight: 600 }}>
          Role
        </Typography>
        <Box
          component="select"
          id="signin-role"
          data-testid="signin-role"
          value={pick}
          onChange={(e: ChangeEvent<HTMLSelectElement>) => setPick(e.target.value)}
          sx={fieldSx}
        >
          <option value="">Nobody</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </Box>
      </Box>
      <Button type="submit" variant="outlined" data-testid="signin-submit">
        Sign in
      </Button>
      <Typography variant="body2" color="text.secondary" data-testid="signed-in-as">
        {userId ? `Signed in as ${userId}${role ? `, ${role}` : ''}` : 'Nobody is signed in'}
      </Typography>
    </Box>
  );
}

function Page({ res, id, sub }: { res: Resource | undefined; id?: string; sub?: string }) {
  if (!res) return <Alert severity="warning">That page does not exist.</Alert>;
  if (!id) return <ListPage res={res} />;
  if (id === 'new') return <FormPage res={res} />;
  if (sub === 'edit') return <FormPage res={res} id={id} />;
  return <DetailPage res={res} id={id} />;
}

export function App() {
  const { pathname } = useLocation();
  const { mode, toggle } = useThemeMode();
  const segments = pathname.replace(/^\/ui\/?/, '').split('/').filter(Boolean);
  const [seg = 'practitioners', id, sub] = segments;
  const res = (RESOURCES as Record<string, Resource | undefined>)[seg];
  const paths = Object.keys(RESOURCES) as Path[];

  return (
    <Box sx={{ minHeight: '100vh' }}>
      <AppBar position="static" elevation={0}>
        <Toolbar sx={{ gap: 2, flexWrap: 'wrap' }}>
          <Typography variant="h6" component="div" sx={{ mr: 2 }}>
            Clinic desk
          </Typography>
          {paths.map((p) => (
            <Button
              key={p}
              color="inherit"
              href={`/ui/${p}`}
              onClick={linkTo(`/ui/${p}`)}
              data-testid={`nav-${p}`}
            >
              {RESOURCES[p].title}
            </Button>
          ))}
          <Box sx={{ flexGrow: 1 }} />
          <Button color="inherit" onClick={toggle} data-testid="theme-toggle">
            {mode === 'light' ? 'Dark mode' : 'Light mode'}
          </Button>
        </Toolbar>
      </AppBar>
      <Box component="main" sx={{ p: { xs: 2, md: 3 }, maxWidth: 1100, mx: 'auto' }}>
        <SignInBar />
        <Box key={pathname}>
          <Page res={res} id={id} sub={sub} />
        </Box>
      </Box>
    </Box>
  );
}
