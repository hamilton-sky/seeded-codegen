import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "../lib/router.tsx";
import { useUserStore } from "../lib/api.ts";
import { cn } from "../lib/utils.ts";
import { Button, Input, Label, NativeSelect } from "./ui.tsx";

const THEME_KEY = "panel-frame-theme";

function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? "light");
  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // storage unavailable; the theme still applies for this page
    }
    setTheme(next);
  }
  return (
    <Button variant="ghost" size="icon" onClick={toggle} aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}>
      {theme === "dark" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      )}
    </Button>
  );
}

function UserMenu() {
  const { id, role, setUser } = useUserStore();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(id ?? "");
  const [draftRole, setDraftRole] = useState(role ?? "");

  function save(e: FormEvent) {
    e.preventDefault();
    setUser(name.trim() || null, draftRole || null);
    setOpen(false);
    void qc.invalidateQueries();
  }
  function signOut() {
    setUser(null, null);
    setName("");
    setDraftRole("");
    setOpen(false);
    void qc.invalidateQueries();
  }

  return (
    <div className="relative">
      <Button variant="outline" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="inline-block size-2 rounded-full bg-emerald-500 data-[off=true]:bg-zinc-400" data-off={!id} />
        {id ? (
          <span>
            {id}
            {role ? <span className="text-muted-foreground"> · {role}</span> : null}
          </span>
        ) : (
          "Sign in"
        )}
      </Button>
      <AnimatePresence>
        {open ? (
          <motion.form
            onSubmit={save}
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 z-40 mt-2 grid w-64 gap-3 rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg"
          >
            <div className="grid gap-2">
              <Label htmlFor="signin-user">User name</Label>
              <Input id="signin-user" value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="signin-role">Role</Label>
              <NativeSelect id="signin-role" value={draftRole} onChange={(e) => setDraftRole(e.target.value)}>
                <option value="">Staff</option>
                <option value="manager">manager</option>
                <option value="finance">finance</option>
              </NativeSelect>
            </div>
            <div className="flex justify-between gap-2">
              <Button variant="ghost" size="sm" onClick={signOut} disabled={!id}>
                Sign out
              </Button>
              <Button type="submit" size="sm">
                Sign in
              </Button>
            </div>
          </motion.form>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

const NAV = [
  { path: "expenses", label: "Expenses" },
  { path: "cost-centres", label: "Cost centres" },
];

export function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const isActive = (p: string) =>
    pathname.startsWith(`/ui/${p}`) || (p === "cost-centres" && (pathname === "/ui/" || pathname === "/ui"));
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link to="/ui/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="grid size-7 place-items-center rounded-md bg-primary text-xs text-primary-foreground">€</span>
            Claims
          </Link>
          <nav aria-label="Main" className="flex items-center gap-1">
            {NAV.map((n) => (
              <Link
                key={n.path}
                to={`/ui/${n.path}`}
                data-testid={`nav-${n.path}`}
                aria-current={isActive(n.path) ? "page" : undefined}
                className={cn(
                  "relative rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
                  isActive(n.path) && "text-foreground",
                )}
              >
                {isActive(n.path) ? (
                  <motion.span
                    layoutId="nav-pill"
                    className="absolute inset-0 -z-10 rounded-md bg-accent"
                    transition={{ type: "spring", stiffness: 500, damping: 40 }}
                  />
                ) : null}
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <UserMenu />
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}
