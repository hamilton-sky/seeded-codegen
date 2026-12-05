import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { BASE, Link, useRoute } from '../lib/router.tsx';
import { readIdentity, writeIdentity, type Identity } from '../lib/identity.ts';
import { useTheme } from '../lib/theme.tsx';
import { Button, Input, Select } from './ui.tsx';
import { cn } from '../lib/utils.ts';

function NavItem({ to, testId, prefix, children }: { to: string; testId: string; prefix: string; children: ReactNode }) {
  const route = useRoute();
  const active = route.pathname === prefix || route.pathname.startsWith(`${prefix}/`);
  return (
    <Link
      to={to}
      data-testid={testId}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'rounded-md px-2.5 py-1 text-sm transition-colors hover:bg-muted',
        active ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground',
      )}
    >
      {children}
    </Link>
  );
}

// The sign-in control: sets who the UI acts as (name and role), then refreshes everything shown.
function IdentityControls() {
  const qc = useQueryClient();
  const [current, setCurrent] = useState<Identity>(readIdentity);
  const [name, setName] = useState(current.id);
  const [role, setRole] = useState(current.role);

  const save = () => {
    const knownRole = role === 'technician' || role === 'supervisor' ? role : '';
    writeIdentity({ id: name.trim(), role: knownRole });
    setCurrent(readIdentity());
    void qc.invalidateQueries();
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground" data-testid="identity-current">
        {current.id ? `Signed in as ${current.id}${current.role ? ` (${current.role})` : ''}` : 'Nobody signed in'}
      </span>
      <Input
        aria-label="User name"
        data-testid="identity-id"
        className="w-32"
        placeholder="User name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Select aria-label="Role" data-testid="identity-role" className="w-32" value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="">No role</option>
        <option value="technician">Technician</option>
        <option value="supervisor">Supervisor</option>
      </Select>
      <Button variant="outline" size="sm" data-testid="identity-save" onClick={save}>
        Sign in
      </Button>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { theme, toggle } = useTheme();
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
          <Link to={`${BASE}/`} className="text-sm font-semibold">
            Campus facilities
          </Link>
          <nav className="flex items-center gap-1">
            <NavItem to={`${BASE}/work-orders`} testId="nav-work-orders" prefix={`${BASE}/work-orders`}>
              Work orders
            </NavItem>
            <NavItem to={`${BASE}/locations`} testId="nav-locations" prefix={`${BASE}/locations`}>
              Locations
            </NavItem>
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <IdentityControls />
            <Button variant="ghost" size="sm" data-testid="theme-toggle" onClick={toggle}>
              {theme === 'dark' ? 'Light theme' : 'Dark theme'}
            </Button>
          </div>
        </div>
      </header>
      <motion.main
        className="mx-auto max-w-6xl p-4"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
      >
        {children}
      </motion.main>
    </div>
  );
}
