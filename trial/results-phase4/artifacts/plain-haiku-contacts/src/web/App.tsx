import type { ReactNode } from "react";
import { ContactDetailPage, ContactNewPage, ContactsListPage } from "./ContactsPages";

// Client routes: /ui/ and /ui/contacts (list), /ui/contacts/new, /ui/contacts/<id>.
function currentPage(): ReactNode {
  const segments = window.location.pathname.split("/").filter((s) => s !== "");
  const rest = segments[0] === "ui" ? segments.slice(1) : segments;

  if (rest.length === 0 || (rest.length === 1 && rest[0] === "contacts")) {
    return <ContactsListPage />;
  }
  if (rest[0] === "contacts" && rest.length === 2) {
    const id = rest[1] ?? "";
    if (id === "new") return <ContactNewPage />;
    return <ContactDetailPage id={id} />;
  }
  return (
    <div role="alert" className="alert" data-testid="contacts-alert">
      Page not found
    </div>
  );
}

export function App() {
  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="/ui/contacts">
          Contacts
        </a>
      </header>
      <main className="content">{currentPage()}</main>
    </div>
  );
}
