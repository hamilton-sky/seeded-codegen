import { DashboardShell, ThemeControl } from "panel-frame-ui";
import { Link, useLocation } from "./router.tsx";
import { ContactList } from "./pages/ContactList.tsx";
import { ContactNew } from "./pages/ContactNew.tsx";
import { ContactDetail } from "./pages/ContactDetail.tsx";

function Page({ path, search }: { path: string; search: string }) {
  const rest = path.replace(/^\/ui\/?/, "").replace(/\/+$/, "");
  const parts = rest ? rest.split("/").map(decodeURIComponent) : [];
  if (parts.length === 0 || (parts.length === 1 && parts[0] === "contacts")) {
    const page = Number(new URLSearchParams(search).get("page"));
    return <ContactList page={Number.isInteger(page) && page >= 1 ? page : 1} />;
  }
  if (parts[0] === "contacts" && parts.length === 2) {
    if (parts[1] === "new") return <ContactNew />;
    return <ContactDetail key={parts[1]} id={parts[1]} />;
  }
  return <ContactList page={1} />;
}

export function App() {
  const { path, search } = useLocation();
  const onContacts = path === "/ui" || path === "/ui/" || path.startsWith("/ui/contacts");
  return (
    <DashboardShell
      brand={<span className="pf-brand app-brand">Address book</span>}
      navigation={
        <Link className="pf-sidebar-link" to="/contacts" aria-current={onContacts ? "page" : undefined}>
          Contacts
        </Link>
      }
      toolbar={<ThemeControl />}
    >
      <Page path={path} search={search} />
    </DashboardShell>
  );
}
