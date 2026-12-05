import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { applyTheme, currentTheme } from "./theme.ts";
import { DEFS, DEF_BY_PATH } from "./resources.ts";
import { DetailPage, FormPage, ListPage } from "./pages.tsx";
import { Link, usePath } from "./router.ts";

function SignIn() {
  const qc = useQueryClient();
  const [user, setUser] = useState(() => localStorage.getItem("codegen-user-id") ?? "");
  const [role, setRole] = useState(() => localStorage.getItem("codegen-user-role") ?? "");
  const [signedAs, setSignedAs] = useState(() => localStorage.getItem("codegen-user-id") ?? "");

  function submit(event: FormEvent) {
    event.preventDefault();
    const name = user.trim();
    if (name) {
      localStorage.setItem("codegen-user-id", name);
      if (role === "it") localStorage.setItem("codegen-user-role", "it");
      else localStorage.removeItem("codegen-user-role");
    } else {
      localStorage.removeItem("codegen-user-id");
      localStorage.removeItem("codegen-user-role");
    }
    setSignedAs(name);
    qc.invalidateQueries();
  }

  return (
    <form className="signin" onSubmit={submit}>
      <label>
        User name
        <input id="signin-user" value={user} onChange={(e) => setUser(e.target.value)} />
      </label>
      <label>
        Role
        <select id="signin-role" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">Staff</option>
          <option value="it">IT</option>
        </select>
      </label>
      <button type="submit">Sign in</button>
      <span className="muted">
        {signedAs ? `signed in as ${signedAs}${localStorage.getItem("codegen-user-role") === "it" ? " (IT)" : ""}` : "not signed in"}
      </span>
    </form>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState(currentTheme);
  return (
    <button
      data-testid="theme-toggle"
      onClick={() => {
        const next = theme === "dark" ? "light" : "dark";
        applyTheme(next);
        setTheme(next);
      }}
    >
      {theme === "dark" ? "Light theme" : "Dark theme"}
    </button>
  );
}

export function App() {
  const href = usePath();
  const pathname = href.split("?")[0];
  const segs = pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean);
  const first = segs[0] ?? DEFS[0].path;
  const def = DEF_BY_PATH[first];
  const current = pathname.split("/").filter(Boolean)[1] ?? "";

  let body;
  if (!def) {
    body = <div role="alert">No such page.</div>;
  } else if (segs.length === 1) {
    body = <ListPage def={def} />;
  } else if (segs[1] === "new") {
    body = <FormPage def={def} />;
  } else if (segs.length === 2) {
    body = <DetailPage def={def} id={segs[1]} />;
  } else if (segs[2] === "edit") {
    body = <FormPage def={def} id={segs[1]} />;
  } else {
    body = <div role="alert">No such page.</div>;
  }

  return (
    <>
      <header className="app-bar">
        <h1>IT assets and licences</h1>
        <nav className="main-nav">
          {DEFS.map((d) => (
            <Link
              key={d.path}
              to={`/ui/${d.path}`}
              data-testid={`nav-${d.path}`}
              aria-current={first === d.path && current !== "" ? "page" : undefined}
            >
              {d.path}
            </Link>
          ))}
        </nav>
        <ThemeToggle />
      </header>
      <main>
        <SignIn />
        {body}
      </main>
    </>
  );
}
