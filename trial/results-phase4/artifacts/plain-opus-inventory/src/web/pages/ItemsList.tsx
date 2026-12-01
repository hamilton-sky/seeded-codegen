import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, EmptyState, PageHeader, Skeleton, Table, type TableColumn } from "panel-frame-ui";
import type { Item } from "../../shared/items.ts";
import { api, errorMessage } from "../api.ts";
import { fieldLabel, showValue } from "../format.ts";
import { Link, navigate } from "../router.tsx";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; items: Item[] };

const columns: TableColumn<Item>[] = [
  {
    key: "sku",
    header: fieldLabel("sku"),
    cell: (item) => <Link to={`/items/${item.id}`}>{item.sku}</Link>,
  },
  { key: "name", header: fieldLabel("name") },
  { key: "quantity", header: fieldLabel("quantity"), align: "end", cell: (item) => showValue(item.quantity) },
  { key: "archived", header: fieldLabel("archived"), cell: (item) => showValue(item.archived) },
];

export function ItemsList() {
  const [state, setState] = useState<State>({ status: "loading" });
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    api<Item[]>("GET", "/items")
      .then((items) => active && setState({ status: "ready", items }))
      .catch((error: unknown) => active && setState({ status: "error", message: errorMessage(error) }));
    return () => {
      active = false;
    };
  }, []);

  // panel-frame-ui's Table renders the rows; mark each with its row id.
  useLayoutEffect(() => {
    if (state.status !== "ready" || !tableRef.current) return;
    const rows = tableRef.current.querySelectorAll("tbody > tr");
    rows.forEach((row, index) => {
      const item = state.items[index];
      if (item) row.setAttribute("data-testid", `items-row-${item.id}`);
    });
  });

  return (
    <>
      <PageHeader
        title="Items"
        description="Stock in the warehouse."
        actions={
          <Button data-testid="items-new" onClick={() => navigate("/items/new")}>
            New
          </Button>
        }
      />
      {state.status === "loading" ? (
        <div aria-busy="true" className="app-loading">
          <Skeleton className="app-skeleton-row" />
          <Skeleton className="app-skeleton-row" />
          <Skeleton className="app-skeleton-row" />
        </div>
      ) : state.status === "error" ? (
        <Alert tone="error" data-testid="items-alert">
          {state.message}
        </Alert>
      ) : state.items.length === 0 ? (
        <div data-testid="items-empty">
          <EmptyState
            title="No items yet"
            description="Add the first item to start tracking stock."
            action={<Button onClick={() => navigate("/items/new")}>Add an item</Button>}
          />
        </div>
      ) : (
        <div ref={tableRef}>
          <Table
            data-testid="items-table"
            caption="Items"
            hideCaption
            columns={columns}
            rows={state.items}
            rowKey={(item) => item.id}
          />
        </div>
      )}
    </>
  );
}
