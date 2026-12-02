import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, EmptyState, PageHeader, Pagination, Table, type TableColumn } from "panel-frame-ui";
import { PAGE_SIZE, type Contact, type ContactPage } from "../../shared/contacts.ts";
import { api } from "../api.ts";
import { Link, navigate } from "../router.tsx";
import { Loading } from "./Loading.tsx";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; page: ContactPage };

function parsePage(value: string | null): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

const columns: TableColumn<Contact>[] = [
  {
    key: "name",
    header: "Name",
    cell: (contact) => <Link href={`/ui/contacts/${contact.id}`}>{contact.name}</Link>,
  },
  { key: "email", header: "Email" },
  { key: "phone", header: "Phone" },
];

export function ContactList({ search }: { search: URLSearchParams }) {
  const page = parsePage(search.get("page"));
  const [state, setState] = useState<State>({ status: "loading" });
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    api<ContactPage>(`/contacts?limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`)
      .then((result) => {
        if (!cancelled) setState({ status: "ready", page: result });
      })
      .catch((error: Error) => {
        if (!cancelled) setState({ status: "error", message: error.message });
      });
    return () => {
      cancelled = true;
    };
  }, [page]);

  const items = state.status === "ready" ? state.page.items : [];

  // panel-frame-ui's Table keys rows but takes no per-row attributes: tag each <tr> with its id.
  useLayoutEffect(() => {
    const rows = tableRef.current?.querySelectorAll("tbody > tr");
    rows?.forEach((row, index) => {
      const contact = items[index];
      if (contact) row.setAttribute("data-testid", `contacts-row-${contact.id}`);
    });
  });

  const pageCount = state.status === "ready" ? Math.max(1, Math.ceil(state.page.total / PAGE_SIZE)) : 1;

  return (
    <div className="app-stack">
      <PageHeader
        title="Contacts"
        description={state.status === "ready" ? `${state.page.total} in total` : undefined}
        actions={
          <Button data-testid="contacts-new" onClick={() => navigate("/ui/contacts/new")}>
            New
          </Button>
        }
      />
      {state.status === "loading" ? <Loading label="Loading contacts" /> : null}
      {state.status === "error" ? (
        <Alert tone="error" data-testid="contacts-alert">
          {state.message}
        </Alert>
      ) : null}
      {state.status === "ready" && items.length === 0 ? (
        <div data-testid="contacts-empty">
          <EmptyState
            title="No contacts"
            description={page > 1 ? "There are no contacts on this page." : "Add your first contact to get started."}
          />
        </div>
      ) : null}
      {state.status === "ready" && items.length > 0 ? (
        <div ref={tableRef}>
          <Table
            data-testid="contacts-table"
            caption="Contacts"
            hideCaption
            columns={columns}
            rows={items}
            rowKey={(contact) => contact.id}
          />
        </div>
      ) : null}
      {state.status === "ready" && (items.length > 0 || page > 1) ? (
        <div data-testid="contacts-pagination">
          <Pagination
            page={page}
            pageCount={pageCount}
            onPageChange={(next) => navigate(next <= 1 ? "/ui/contacts" : `/ui/contacts?page=${next}`)}
          />
        </div>
      ) : null}
    </div>
  );
}
