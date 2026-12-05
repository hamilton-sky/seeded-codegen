import { useState, type ReactNode, type FormEvent } from "react";
import { motion } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, pathOf, useLocationPath } from "../lib/router.tsx";
import { currentUser } from "../lib/api.ts";
import { Button, Input, Select, cn } from "./ui.tsx";

const navItems = [
  { to: "/ui/locations", testId: "nav-locations", label: "Locations" },
  { to: "/ui/work-orders", testId: "nav-work-orders", label: "Work orders" },
];

export function Shell({ children }: { children: ReactNode }) {
  const path = pathOf(useLocationPath());
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2">
          <Link to="/ui/" className="text-sm font-semibold tracking-tight">
            Campus facilities
          </Link>
          <button
            type="button"
            data-testid="nav-menu-button"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            className="cursor-pointer rounded-md border border-border px-2 py-0.5 text-xs md:hidden"
          >
            Menu
          </button>
          <nav className={cn(menuOpen ? "flex" : "hidden", "w-full flex-col gap-1 md:flex md:w-auto md:flex-row")}>
            {navItems.map((item) => {
              const active = path === item.to || path.startsWith(`${item.to}/`);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  data-testid={item.testId}
                  onClick={() => setMenuOpen(false)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-[13px] transition-colors hover:bg-accent",
                    active && "bg-accent font-medium",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <SignIn />
            <ThemeToggle />
          </div>
        </div>
      </header>
      <motion.main
        key={path}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
        className="mx-auto max-w-6xl px-4 py-4"
      >
        {children}
      </motion.main>
    </div>
  );
}

/** Sets who the UI acts as: the user name and role, kept in localStorage. */
function SignIn() {
  const queryClient = useQueryClient();
  const initial = currentUser();
  const [name, setName] = useState(initial.id ?? "");
  const [role, setRole] = useState(initial.role ?? "");
  const [saved, setSaved] = useState(Boolean(initial.id));

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed) {
      localStorage.setItem("codegen-user-id", trimmed);
      if (role) localStorage.setItem("codegen-user-role", role);
      else localStorage.removeItem("codegen-user-role");
    } else {
      localStorage.removeItem("codegen-user-id");
      localStorage.removeItem("codegen-user-role");
    }
    setSaved(Boolean(trimmed));
    void queryClient.invalidateQueries();
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-1.5" aria-label="Sign in">
      <Input
        id="codegen-user-id-input"
        aria-label="Signed in as"
        placeholder="Your name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="h-7 w-32 text-xs"
      />
      <Select
        aria-label="Role"
        value={role}
        onChange={(e) => setRole(e.target.value)}
        className="h-7 w-auto text-xs"
      >
        <option value="">No role</option>
        <option value="technician">Technician</option>
        <option value="supervisor">Supervisor</option>
      </Select>
      <Button type="submit" size="sm" variant="outline">
        {saved ? "Update" : "Sign in"}
      </Button>
    </form>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? "dark");
  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("panel-frame-theme", next);
    setTheme(next);
  }
  return (
    <Button type="button" size="sm" variant="ghost" aria-label="Switch theme" onClick={toggle}>
      {theme === "dark" ? "Light" : "Dark"}
    </Button>
  );
}
