import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, EmptyState, PageHeader, Skeleton, Table } from "panel-frame-ui";
import type { Item } from "../../shared/items.ts";
import { api, errorMessage } from "../api.ts";
import { Link, useRouter } from "../router.tsx";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; rows: Item[] };

export function ItemsList() {
  const { navigate } = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    api<Item[]>("GET", "/items")
      .then((rows) => live && setState({ status: "ready", rows }))
      .catch((err) => live && setState({ status: "error", message: errorMessage(err) }));
    return () => {
      live = false;
    };
  }, []);

  // panel-frame-ui's Table takes no per-row props, so name each row after render.
  useLayoutEffect(() => {
    if (state.status !== "ready" || !wrapRef.current) return;
    const trs = wrapRef.current.querySelectorAll("tbody > tr");
    trs.forEach((tr, i) => {
      const row = state.rows[i];
      if (row) tr.setAttribute("data-testid", `items-row-${row.id}`);
    });
  });

  return (
    <div className="app-stack">
      <PageHeader
        title="Items"
        description="Stock in the warehouse"
        actions={
          <Button data-testid="items-new" onClick={() => navigate("/items/new")}>
            New
          </Button>
        }
      />
      {state.status === "loading" ? (
        <div aria-busy="true" aria-label="Loading items">
          <Skeleton className="app-skeleton-line" />
          <Skeleton className="app-skeleton-line" />
          <Skeleton className="app-skeleton-line" />
        </div>
      ) : state.status === "error" ? (
        <Alert tone="error" data-testid="items-alert">
          {state.message}
        </Alert>
      ) : state.rows.length === 0 ? (
        <div data-testid="items-empty">
          <EmptyState title="No items yet" description="Add the first item to start tracking stock." />
        </div>
      ) : (
        <div ref={wrapRef}>
          <Table<Item>
            data-testid="items-table"
            caption="Items"
            hideCaption
            columns={[
              { key: "sku", header: "Sku", cell: (row) => <Link to={`/items/${row.id}`}>{row.sku}</Link> },
              { key: "name", header: "Name" },
              { key: "quantity", header: "Quantity", align: "end" },
              { key: "archived", header: "Archived" },
            ]}
            rows={state.rows}
            rowKey={(row) => row.id}
          />
        </div>
      )}
    </div>
  );
}
