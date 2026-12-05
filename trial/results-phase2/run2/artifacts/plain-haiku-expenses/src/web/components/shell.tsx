import { useState, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { Link, navigate, useLocation } from '../lib/router.tsx';
import { currentTheme, setTheme, type Theme } from '../lib/theme.ts';
import { Button, Input, Select } from './ui.tsx';

function NavItem({ to, testId, active, children }: { to: string; testId: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      to={to}
      data-testid={testId}
      aria-current={active ? 'page' : undefined}
      className={
        active
          ? 'rounded-md bg-muted px-3 py-1.5 text-sm font-medium'
          : 'rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground'
      }
    >
      {children}
    </Link>
  );
}

function ThemeToggle() {
  const [theme, setCurrent] = useState<Theme>(() => currentTheme());
  const next: Theme = theme === 'light' ? 'dark' : 'light';
  return (
    <Button
      variant="ghost"
      size="sm"
      data-testid="theme-toggle"
      aria-label={`Switch to ${next} theme`}
      onClick={() => {
        setTheme(next);
        setCurrent(next);
      }}
    >
      {next === 'dark' ? 'Dark' : 'Light'}
    </Button>
  );
}

/** Who the UI acts as: a user name and an optional role, kept in the browser. */
function SignIn() {
  const queryClient = useQueryClient();
  const [name, setName] = useState(() => localStorage.getItem('codegen-user-id') ?? '');
  const [role, setRole] = useState(() => localStorage.getItem('codegen-user-role') ?? '');
  const [saved, setSaved] = useState(() => localStorage.getItem('codegen-user-id') ?? '');

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed) localStorage.setItem('codegen-user-id', trimmed);
    else localStorage.removeItem('codegen-user-id');
    if (trimmed && role) localStorage.setItem('codegen-user-role', role);
    else localStorage.removeItem('codegen-user-role');
    setSaved(trimmed);
    void queryClient.invalidateQueries();
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2" aria-label="Sign in">
      <span className="text-xs text-muted-foreground" data-testid="user-current">
        {saved ? `Signed in as ${saved}` : 'Nobody signed in'}
      </span>
      <Input
        aria-label="User name"
        data-testid="user-name"
        className="h-8 w-36"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="User name"
      />
      <Select aria-label="Role" data-testid="user-role" className="h-8 w-28" value={role} onChange={(event) => setRole(event.target.value)}>
        <option value="">No role</option>
        <option value="manager">Manager</option>
        <option value="finance">Finance</option>
      </Select>
      <Button type="submit" size="sm" variant="outline" data-testid="user-save">
        Sign in
      </Button>
    </form>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const inCentres = pathname.startsWith('/ui/cost-centres') || pathname === '/ui' || pathname === '/ui/';
  const inExpenses = pathname.startsWith('/ui/expenses');
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <button type="button" onClick={() => navigate('/ui/')} className="cursor-pointer font-semibold">
            Expense claims
          </button>
          <nav aria-label="Main" className="flex gap-1">
            <NavItem to="/ui/cost-centres" testId="nav-cost-centres" active={inCentres}>
              Cost centres
            </NavItem>
            <NavItem to="/ui/expenses" testId="nav-expenses" active={inExpenses}>
              Expenses
            </NavItem>
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <SignIn />
            <ThemeToggle />
          </div>
        </div>
      </header>
      <motion.main
        key={pathname}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
        className="mx-auto max-w-6xl px-4 py-6"
      >
        {children}
      </motion.main>
    </div>
  );
}
