import { Alert, DashboardShell, ThemeControl } from "panel-frame-ui";
import { Link, useLocation } from "./router.tsx";
import { ContactDetail } from "./pages/ContactDetail.tsx";
import { ContactList } from "./pages/ContactList.tsx";
import { ContactNew } from "./pages/ContactNew.tsx";

function Page({ pathname, search }: { pathname: string; search: URLSearchParams }) {
  const parts = pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return <ContactList search={search} />;
  if (parts[0] === "contacts") {
    if (parts.length === 1) return <ContactList search={search} />;
    if (parts.length === 2 && parts[1] === "new") return <ContactNew />;
    if (parts.length === 2) return <ContactDetail key={parts[1]} id={parts[1]} />;
  }
  return (
    <Alert tone="error" data-testid="contacts-alert">
      Page not found
    </Alert>
  );
}

export function App() {
  const location = useLocation();
  const onContacts = location.pathname === "/ui" || location.pathname.startsWith("/ui/contacts") || location.pathname === "/ui/";
  return (
    <DashboardShell
      brand={<span className="pf-brand">Address book</span>}
      navigation={
        <Link className="pf-sidebar-link" href="/ui/contacts" aria-current={onContacts ? "page" : undefined}>
          Contacts
        </Link>
      }
      toolbar={<ThemeControl />}
    >
      <Page pathname={location.pathname} search={location.searchParams} />
    </DashboardShell>
  );
}
