import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { currentUser, ROLE_KEY, USER_KEY } from "../lib/api.ts";
import { Link, useLocation } from "../lib/router.tsx";
import { cn } from "../lib/utils.ts";
import { Button, Input, NativeSelect } from "./ui.tsx";

const THEME_KEY = "panel-frame-theme";

function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* storage unavailable */
    }
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
    setTheme(next);
  }
  return (
    <Button variant="ghost" size="icon" aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"} onClick={toggle}>
      {theme === "dark" ? (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      )}
    </Button>
  );
}

function Identity() {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(currentUser);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(user.id ?? "");
  const [role, setRole] = useState(user.role ?? "");

  function apply(id: string | null, r: string | null) {
    try {
      if (id) localStorage.setItem(USER_KEY, id);
      else localStorage.removeItem(USER_KEY);
      if (id && r) localStorage.setItem(ROLE_KEY, r);
      else localStorage.removeItem(ROLE_KEY);
    } catch {
      /* storage unavailable */
    }
    setUser(currentUser());
    setOpen(false);
    void queryClient.invalidateQueries();
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    apply(name.trim() || null, role || null);
  }

  return (
    <div className="relative">
      <Button variant="outline" size="sm" aria-label="Account" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="size-2 rounded-full bg-emerald-500 data-[off=true]:bg-muted-foreground" data-off={!user.id} />
        {user.id ? `${user.id}${user.role ? ` · ${user.role}` : ""}` : "Not signed in"}
      </Button>
      <AnimatePresence>
        {open ? (
          <motion.form
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.12 }}
            onSubmit={onSubmit}
            className="absolute right-0 z-20 mt-2 grid w-64 gap-3 rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg"
          >
            <p className="text-sm font-medium">Act as</p>
            <Input aria-label="User to act as" placeholder="user name" value={name} onChange={(e) => setName(e.target.value)} />
            <NativeSelect aria-label="Acting role" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="">staff (no role)</option>
              <option value="manager">manager</option>
              <option value="finance">finance</option>
            </NativeSelect>
            <div className="flex justify-between gap-2">
              <Button variant="ghost" size="sm" onClick={() => apply(null, null)}>
                Sign out
              </Button>
              <Button type="submit" size="sm">
                Switch user
              </Button>
            </div>
          </motion.form>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

const navItems = [
  { path: "cost-centres", label: "Cost centres" },
  { path: "expenses", label: "Expenses" },
];

export function Shell({ children }: { children: ReactNode }) {
  const { path } = useLocation();
  const section = path.replace(/^\/ui\/?/, "").split("/")[0] || "cost-centres";
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/ui/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="grid size-7 place-items-center rounded-md bg-primary text-xs text-primary-foreground">€</span>
            Expense reports
          </Link>
          <nav aria-label="Main" className="flex items-center gap-1">
            {navItems.map((item) => (
              <Link
                key={item.path}
                href={`/ui/${item.path}`}
                data-testid={`nav-${item.path}`}
                aria-current={section === item.path ? "page" : undefined}
                className={cn(
                  "relative isolate rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground",
                  section === item.path && "text-foreground",
                )}
              >
                {section === item.path ? (
                  <motion.span layoutId="nav-active" className="absolute inset-0 -z-10 rounded-md bg-accent" transition={{ duration: 0.2 }} />
                ) : null}
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Identity />
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8">{children}</main>
    </div>
  );
}
