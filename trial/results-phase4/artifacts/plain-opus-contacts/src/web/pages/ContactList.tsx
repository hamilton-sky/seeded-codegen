import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, EmptyState, PageHeader, Pagination, Table } from "panel-frame-ui";
import type { Contact, ContactPage } from "../../shared/contacts.ts";
import { api } from "../api.ts";
import { Link, navigate } from "../router.tsx";
import { Loading } from "./common.tsx";

const PAGE_SIZE = 20;

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: ContactPage };

export function ContactList({ page }: { page: number }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    api<ContactPage>(`/contacts?limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`)
      .then((data) => !cancelled && setState({ status: "ready", data }))
      .catch((e: Error) => !cancelled && setState({ status: "error", message: e.message }));
    return () => {
      cancelled = true;
    };
  }, [page]);

  const items = state.status === "ready" ? state.data.items : [];

  // panel-frame-ui's Table does not take row props, so tag the rows after render.
  useLayoutEffect(() => {
    const rows = tableRef.current?.querySelectorAll("tbody > tr");
    rows?.forEach((tr, i) => {
      const item = items[i];
      if (item) tr.setAttribute("data-testid", `contacts-row-${item.id}`);
    });
  });

  let body;
  if (state.status === "loading") body = <Loading />;
  else if (state.status === "error")
    body = (
      <Alert tone="error" data-testid="contacts-alert">
        {state.message}
      </Alert>
    );
  else if (state.data.items.length === 0 && state.data.total === 0)
    body = (
      <div data-testid="contacts-empty">
        <EmptyState title="No contacts yet" description="Add your first contact to get started." />
      </div>
    );
  else {
    const pageCount = Math.max(1, Math.ceil(state.data.total / PAGE_SIZE));
    body = (
      <div className="app-stack">
        <div ref={tableRef}>
          <Table<Contact>
            data-testid="contacts-table"
            caption={`${state.data.total} contact${state.data.total === 1 ? "" : "s"}`}
            columns={[
              { key: "name", header: "Name", cell: (c) => <Link to={`/contacts/${c.id}`}>{c.name}</Link> },
              { key: "email", header: "Email" },
              { key: "phone", header: "Phone" },
            ]}
            rows={items}
            rowKey={(c) => c.id}
            empty="No contacts on this page."
          />
        </div>
        <div data-testid="contacts-pagination">
          <Pagination
            page={page}
            pageCount={Math.max(pageCount, page)}
            onPageChange={(p) => navigate(`/contacts?page=${p}`)}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="app-stack">
      <PageHeader
        title="Contacts"
        description="Everyone in your address book, A to Z."
        actions={
          <Button data-testid="contacts-new" onClick={() => navigate("/contacts/new")}>
            New
          </Button>
        }
      />
      {body}
    </div>
  );
}
