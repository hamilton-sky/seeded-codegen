import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Link, cn, setSession, useLocation, useSession, useTheme } from "../lib/core.tsx";
import { Button, Input, Label, NativeSelect } from "./ui.tsx";

const NAV = [
  { path: "cost-centres", label: "Cost centres" },
  { path: "expenses", label: "Expenses" },
];

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const { path } = useLocation();
  const current = path === "/" ? "cost-centres" : path.split("/")[1];
  return (
    <>
      {NAV.map((n) => (
        <Link
          key={n.path}
          to={`/${n.path}`}
          data-testid={`nav-${n.path}`}
          onClick={onNavigate}
          aria-current={current === n.path ? "page" : undefined}
          className={cn(
            "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
            current === n.path ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-accent",
          )}
        >
          {n.label}
        </Link>
      ))}
    </>
  );
}

function SessionControl() {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState(session.userId ?? "");
  const [role, setRole] = useState(session.role ?? "");
  return (
    <div className="relative">
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setUser(session.userId ?? "");
          setRole(session.role ?? "");
          setOpen((o) => !o);
        }}
        aria-expanded={open}
      >
        <span className={cn("size-2 rounded-full", session.userId ? "bg-emerald-500" : "bg-muted-foreground/50")} />
        {session.userId ? (
          <span>
            {session.userId}
            {session.role && <span className="text-muted-foreground"> · {session.role}</span>}
          </span>
        ) : (
          "Sign in"
        )}
      </Button>
      <AnimatePresence>
        {open && (
          <motion.form
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 z-30 mt-2 w-64 space-y-3 rounded-xl border bg-popover p-4 shadow-lg"
            onSubmit={(e) => {
              e.preventDefault();
              setSession(user, role);
              setOpen(false);
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="session-user">User name</Label>
              <Input id="session-user" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="session-role">Role</Label>
              <NativeSelect id="session-role" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">Staff</option>
                <option value="manager">manager</option>
                <option value="finance">finance</option>
              </NativeSelect>
            </div>
            <div className="flex justify-between gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSession("", "");
                  setOpen(false);
                }}
              >
                Sign out
              </Button>
              <Button type="submit" size="sm">
                Sign in
              </Button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { theme, toggle } = useTheme();
  const [menu, setMenu] = useState(false);
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
          <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="grid size-7 place-items-center rounded-md bg-primary text-xs text-primary-foreground">€</span>
            <span className="hidden sm:inline">Expenses</span>
          </Link>
          <nav
            aria-label="Main"
            className={cn(
              menu ? "flex" : "hidden",
              "absolute inset-x-0 top-14 flex-col gap-1 border-b bg-background p-3 shadow-sm",
              "md:static md:flex md:flex-row md:items-center md:border-0 md:bg-transparent md:p-0 md:shadow-none",
            )}
          >
            <NavLinks onNavigate={() => setMenu(false)} />
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <SessionControl />
            <Button variant="ghost" size="icon" onClick={toggle} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>
              {theme === "dark" ? "☀" : "☾"}
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="md:hidden"
              data-testid="nav-menu-button"
              aria-label="Open navigation"
              aria-expanded={menu}
              onClick={() => setMenu((m) => !m)}
            >
              ☰
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}

export function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
