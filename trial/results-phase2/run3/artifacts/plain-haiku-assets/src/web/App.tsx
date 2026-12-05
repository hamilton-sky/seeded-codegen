import { useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DetailPage, FormPage, ListPage } from "./pages";
import { linkClick, usePathname } from "./router";
import { RESOURCES, type ResourceDef } from "./resources";

// Sign-in is just the user name and role kept in localStorage; the API reads them from headers.
function Who() {
  const qc = useQueryClient();
  const [user, setUser] = useState(localStorage.getItem("codegen-user-id") ?? "");
  const [role, setRole] = useState(localStorage.getItem("codegen-user-role") ?? "");

  function submit(e: FormEvent) {
    e.preventDefault();
    const name = user.trim();
    if (name) {
      localStorage.setItem("codegen-user-id", name);
      if (role) localStorage.setItem("codegen-user-role", role);
      else localStorage.removeItem("codegen-user-role");
    } else {
      localStorage.removeItem("codegen-user-id");
      localStorage.removeItem("codegen-user-role");
    }
    qc.invalidateQueries();
  }

  return (
    <form className="who" onSubmit={submit}>
      <label htmlFor="who-user">Signed in as</label>
      <input id="who-user" value={user} onChange={(e) => setUser(e.target.value)} placeholder="nobody" />
      <select id="who-role" aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="">Staff</option>
        <option value="it">IT</option>
      </select>
      <button type="submit">Set</button>
    </form>
  );
}

function renderRoute(res: ResourceDef | undefined, parts: string[], search: string): ReactNode {
  if (!res) return <div role="alert" className="alert">Page not found</div>;
  const [, second, third] = parts;
  if (second === undefined) return <ListPage res={res} search={search} />;
  if (second === "new") return <FormPage res={res} id={null} />;
  if (third === "edit" && res.canEdit) return <FormPage res={res} id={second} />;
  return <DetailPage res={res} id={second} />;
}

export function App() {
  const location = usePathname();
  const url = new URL(location, "http://localhost");
  const parts = url.pathname
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter(Boolean)
    .map((s) => decodeURIComponent(s));
  const resource = parts.length === 0 ? RESOURCES[0] : RESOURCES.find((r) => r.path === parts[0]);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">IT ASSETS // LICENCES</div>
        <nav className="nav">
          {RESOURCES.map((r) => {
            const href = `/ui/${r.path}`;
            const active = resource?.path === r.path;
            return (
              <a
                key={r.path}
                data-testid={`nav-${r.path}`}
                href={href}
                className={active ? "active" : undefined}
                onClick={(e) => linkClick(e, href)}
              >
                {r.title}
              </a>
            );
          })}
        </nav>
        <Who />
      </header>
      <main key={url.pathname} className="page">
        {renderRoute(resource, parts, url.search)}
      </main>
    </div>
  );
}
