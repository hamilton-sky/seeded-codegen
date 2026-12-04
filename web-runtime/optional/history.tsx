// The History panel of an audited row's detail page: who changed it, when, and the fields before and after, newest
// first, from GET /audit. Someone the audit rule does not let read the log sees a short note instead. Built from the UI
// kit's contract components only. Copied as is into a --ui app (src/web/runtime/history.tsx) only when the spec says `audit`.
import { useEffect, useState, type ReactNode } from "react";
import { Alert, Skeleton, Table } from "../ui/index.tsx";
import { describeChange, fetchHistory, type AuditEntry } from "./workspaces.ts";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; entries: AuditEntry[] };

/** The panel for the rows of `resource`: `panel: historyPanel("Task")` in the resource's page config. */
export function historyPanel(resource: string): (props: { id: string }) => ReactNode {
  return function History({ id }: { id: string }) {
    const [state, setState] = useState<State>({ status: "loading" });
    useEffect(() => {
      let live = true;
      fetchHistory(resource, id).then(
        (entries) => live && setState({ status: "ok", entries }),
        (e: unknown) => live && setState({ status: "error", message: e instanceof Error ? e.message : String(e) }),
      );
      return () => {
        live = false;
      };
    }, [id]);
    return (
      <section aria-label="History" data-testid="history" style={{ marginBlockStart: "1.5rem" }}>
        {state.status === "loading" ? <Skeleton style={{ height: "2.5rem" }} /> : null}
        {state.status === "error" ? (
          <Alert data-testid="history-error" tone="info">
            {state.message}
          </Alert>
        ) : null}
        {state.status === "ok" ? (
          <Table
            caption="History"
            columns={[
              { key: "when", header: "When", cell: (e) => new Date(e.at).toLocaleString() },
              { key: "who", header: "Who", cell: (e) => e.actorId ?? "nobody" },
              { key: "what", header: "What", cell: (e) => e.action },
              { key: "changes", header: "Changes", cell: (e) => describeChange(e) },
            ]}
            data-testid="history-table"
            empty="No changes recorded."
            rowKey={(e) => `${e.at}-${e.action}-${e.rowId}`}
            rows={state.entries}
          />
        ) : null}
      </section>
    );
  };
}
