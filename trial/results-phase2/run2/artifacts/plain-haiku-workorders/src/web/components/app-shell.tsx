import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "./ui/button.tsx";
import { Input, Select } from "./ui/form.tsx";
import { Link } from "../lib/router.tsx";
import { useSession } from "../lib/session.ts";
import { useTheme } from "../lib/theme.tsx";

function navClass(): string {
  return "rounded-md px-2.5 py-1 text-sm font-medium text-foreground hover:bg-muted";
}

function SignIn() {
  const userId = useSession((s) => s.userId);
  const role = useSession((s) => s.role);
  const signIn = useSession((s) => s.signIn);
  const signOut = useSession((s) => s.signOut);
  const queryClient = useQueryClient();
  const [name, setName] = useState(userId);
  const [chosen, setChosen] = useState(role);

  if (userId) {
    return (
      <div className="flex items-center gap-2 text-xs">
        <span>
          Signed in as <strong>{userId}</strong>
          {role ? ` (${role})` : ""}
        </span>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            signOut();
            void queryClient.invalidateQueries();
          }}
        >
          Sign out
        </Button>
      </div>
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    signIn(trimmed, chosen);
    void queryClient.invalidateQueries();
  }

  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={submit}>
      <Input
        aria-label="User name"
        data-testid="sign-in-user"
        placeholder="User name"
        className="w-36"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Select
        aria-label="Role"
        data-testid="sign-in-role"
        className="w-36"
        value={chosen}
        onChange={(e) => setChosen(e.target.value)}
      >
        <option value="">No role</option>
        <option value="technician">Technician</option>
        <option value="supervisor">Supervisor</option>
      </Select>
      <Button type="submit" size="sm">
        Sign in
      </Button>
    </form>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { theme, toggle } = useTheme();
  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2">
          <Link to="/ui/" className="font-semibold tracking-tight">
            Campus facilities
          </Link>
          <nav className="flex items-center gap-1">
            <Link to="/ui/locations" data-testid="nav-locations" className={navClass()}>
              Locations
            </Link>
            <Link to="/ui/work-orders" data-testid="nav-work-orders" className={navClass()}>
              Work orders
            </Link>
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <SignIn />
            <Button variant="outline" size="sm" data-testid="theme-toggle" onClick={toggle}>
              {theme === "dark" ? "Light theme" : "Dark theme"}
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-4">{children}</main>
    </div>
  );
}
