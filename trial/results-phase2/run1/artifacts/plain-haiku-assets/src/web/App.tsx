import { useState } from "react";
import { queryClient } from "./api.ts";
import { Link, parseRoute, useLocationString } from "./router.tsx";
import { DetailPage, FormPage, ListPage } from "./pages.tsx";
import { RESOURCES, RESOURCE_LIST, labelOf, type ResourceDef } from "./config.ts";

function SignIn() {
  const current = localStorage.getItem("codegen-user-id") ?? "";
  const [name, setName] = useState(current);
  const [isIt, setIsIt] = useState(localStorage.getItem("codegen-user-role") === "it");
  const [, bump] = useState(0);

  const save = () => {
    const n = name.trim();
    if (n) {
      localStorage.setItem("codegen-user-id", n);
      if (isIt) localStorage.setItem("codegen-user-role", "it");
      else localStorage.removeItem("codegen-user-role");
    } else {
      localStorage.removeItem("codegen-user-id");
      localStorage.removeItem("codegen-user-role");
    }
    void queryClient.invalidateQueries();
    bump((x) => x + 1);
  };

  const signOut = () => {
    localStorage.removeItem("codegen-user-id");
    localStorage.removeItem("codegen-user-role");
    setName("");
    setIsIt(false);
    void queryClient.invalidateQueries();
    bump((x) => x + 1);
  };

  return (
    <div className="signin">
      <span data-testid="signin-status">
        {current ? `Signed in as ${current}${localStorage.getItem("codegen-user-role") === "it" ? " (IT)" : ""}` : "Not signed in"}
      </span>
      <label htmlFor="signin-user">User name</label>
      <input id="signin-user" data-testid="signin-user" value={name} onChange={(e) => setName(e.target.value)} />
      <label className="check">
        <input type="checkbox" id="signin-it" data-testid="signin-it" checked={isIt} onChange={(e) => setIsIt(e.target.checked)} />
        IT staff
      </label>
      <button type="button" data-testid="signin-save" onClick={save}>
        Sign in
      </button>
      <button type="button" data-testid="signin-out" onClick={signOut}>
        Sign out
      </button>
    </div>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? "dark");
  return (
    <button
      type="button"
      data-testid="theme-toggle"
      onClick={() => {
        const next = theme === "dark" ? "light" : "dark";
        localStorage.setItem("panel-frame-theme", next);
        document.documentElement.dataset.theme = next;
        setTheme(next);
      }}
    >
      {theme === "dark" ? "Light theme" : "Dark theme"}
    </button>
  );
}

function renderPage(path: string, kind: string, id: string) {
  const def = (RESOURCES as Record<string, ResourceDef | undefined>)[path];
  if (!def) {
    return (
      <p role="alert" className="alert" data-testid="home-alert">
        No such page.
      </p>
    );
  }
  if (kind === "list") return <ListPage def={def} />;
  if (kind === "new") return <FormPage def={def} />;
  if (kind === "detail") return <DetailPage def={def} id={id} />;
  return <FormPage def={def} id={id} />;
}

export function App() {
  const loc = useLocationString();
  const route = parseRoute(loc);
  const [menuOpen, setMenuOpen] = useState(false);
  const id = route.kind === "list" || route.kind === "new" ? "" : route.id;

  return (
    <div className="shell">
      <header className="top">
        <strong className="brand">IT assets &amp; licences</strong>
        <button
          type="button"
          data-testid="nav-menu-button"
          className="menu-button"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          Menu
        </button>
        <nav className={menuOpen ? "nav open" : "nav"}>
          {RESOURCE_LIST.map((p) => (
            <Link
              key={p}
              to={`/ui/${p}`}
              data-testid={`nav-${p}`}
              className={route.path === p ? "active" : undefined}
              onClick={() => setMenuOpen(false)}
            >
              {labelOf(p)}
            </Link>
          ))}
        </nav>
        <SignIn />
        <ThemeToggle />
      </header>
      <main key={`${route.path}-${route.kind}-${id}`} className="content">
        {renderPage(route.path, route.kind, id)}
      </main>
    </div>
  );
}
