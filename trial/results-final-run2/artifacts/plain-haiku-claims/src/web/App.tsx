import { motion } from 'motion/react';
import { AppBar, Alert, Button, Container, Stack, Toolbar, Typography } from '@mui/material';
import { useThemeMode } from './theme.tsx';
import { AppLink, useLocation } from './router.tsx';
import { ResourceList } from './ResourceList.tsx';
import { ResourceForm } from './ResourceForm.tsx';
import { ResourceDetail } from './ResourceDetail.tsx';
import { SignIn } from './SignIn.tsx';
import { labelOf, resources } from './resources.ts';
import { parseRoute, type Route } from './routes.ts';

export function App() {
  const { pathname } = useLocation();
  const route = parseRoute(pathname);

  return (
    <>
      <AppBar position="sticky" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Toolbar sx={{ gap: 2, flexWrap: 'wrap' }}>
          <Typography variant="h6" component="div" sx={{ fontFamily: 'Georgia, serif', mr: 2 }}>
            Claims office
          </Typography>
          <Stack direction="row" spacing={2} sx={{ flexGrow: 1 }} flexWrap="wrap" useFlexGap>
            {resources.map((r) => (
              <AppLink key={r.path} to={`/ui/${r.path}`}>
                {labelOf(r.path)}
              </AppLink>
            ))}
          </Stack>
          <SignIn />
          <ThemeToggle />
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 4 }}>
        <motion.div
          key={route.key}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
        >
          <PageFor route={route} />
        </motion.div>
      </Container>
    </>
  );
}

function PageFor({ route }: { route: Route }) {
  const res = route.resource;
  if (route.kind === 'missing' || !res) {
    return <Alert severity="warning">That page does not exist.</Alert>;
  }
  switch (route.kind) {
    case 'list':
      return <ResourceList resource={res} />;
    case 'new':
      return <ResourceForm resource={res} id={null} />;
    case 'edit':
      return <ResourceForm resource={res} id={route.id ?? ''} />;
    case 'detail':
      return <ResourceDetail resource={res} id={route.id ?? ''} />;
  }
}

function ThemeToggle() {
  const { mode, toggle } = useThemeMode();
  return (
    <Button color="inherit" data-testid="theme-toggle" onClick={toggle}>
      {mode === 'light' ? 'Dark' : 'Light'}
    </Button>
  );
}
