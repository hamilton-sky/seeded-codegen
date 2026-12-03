import type { ReactNode } from "react";
import { DetailPage } from "./detail.tsx";
import { FormPage } from "./form.tsx";
import { ListPage } from "./list.tsx";
import { useIdentity } from "./identity.ts";
import { Link, usePath } from "./router.ts";
import { findResource, resources } from "./resources.ts";

export function App() {
  const path = usePath();
  return (
    <Shell>
      <Routes path={path} />
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const name = useIdentity((state) => state.name);
  const role = useIdentity((state) => state.role);
  const setName = useIdentity((state) => state.setName);
  const setRole = useIdentity((state) => state.setRole);
  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/ui/" className="brand">
          hiring//pipeline
        </Link>
        <nav>
          {resources.map((resource) => (
            <Link key={resource.path} to={`/ui/${resource.path}`}>
              {resource.path}
            </Link>
          ))}
        </nav>
        <div className="identity">
          <label htmlFor="identity-name">Signed in as</label>
          <input
            id="identity-name"
            data-testid="identity-name"
            type="text"
            value={name}
            placeholder="user name"
            onChange={(event) => setName(event.target.value)}
          />
          <select
            id="identity-role"
            data-testid="identity-role"
            aria-label="Role"
            value={role}
            onChange={(event) => setRole(event.target.value)}
          >
            <option value="">no role</option>
            <option value="recruiter">recruiter</option>
            <option value="interviewer">interviewer</option>
            <option value="manager">manager</option>
          </select>
        </div>
      </header>
      <main className="content">{children}</main>
    </div>
  );
}

// Client routes under /ui: /ui/<path>, /ui/<path>/new, /ui/<path>/<id>, /ui/<path>/<id>/edit.
function Routes({ path }: { path: string }) {
  const pathname = path.split("?")[0];
  const parts = pathname
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter((part) => part.length > 0);

  if (parts.length === 0) return <ListPage def={resources[0]} />;

  const def = findResource(parts[0]);
  if (!def) return <NotFound />;

  if (parts.length === 1) return <ListPage def={def} />;
  if (parts.length === 2 && parts[1] === "new") return <FormPage def={def} />;
  if (parts.length === 2) return <DetailPage def={def} id={parts[1]} />;
  if (parts.length === 3 && parts[2] === "edit") return <FormPage def={def} id={parts[1]} />;
  return <NotFound />;
}

function NotFound() {
  return (
    <section className="page">
      <div role="alert" data-testid="app-alert" className="alert">
        Nothing lives at this address.
      </div>
    </section>
  );
}
