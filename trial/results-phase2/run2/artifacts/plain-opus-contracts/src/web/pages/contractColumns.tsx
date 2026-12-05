import type { TableColumn } from "panel-frame-ui";
import { Badge } from "panel-frame-ui";
import type { Contract, ContractStatus } from "../../shared/contracts.ts";
import type { Supplier } from "../../shared/suppliers.ts";
import { labelOf } from "../api.ts";
import { Link } from "../router.tsx";

export const statusTone: Record<ContractStatus, "neutral" | "success" | "warning" | "danger" | "accent"> = {
  draft: "neutral",
  active: "success",
  terminated: "danger",
  expired: "warning",
};

export function StatusBadge({ status }: { status: ContractStatus }) {
  return <Badge tone={statusTone[status]}>{status}</Badge>;
}

export function DocumentLink({ id }: { id: string | null }) {
  if (!id) return null;
  return (
    <a href={`/files/${id}`} target="_blank" rel="noreferrer">
      {id}
    </a>
  );
}

/** The contract table's columns, every field but the long notes. */
export function contractColumns(suppliers: Supplier[] | undefined, withSupplier = true): TableColumn<Contract>[] {
  const nameOf = (id: string) => suppliers?.find((s) => s.id === id)?.name ?? "";
  const col = (key: keyof Contract, cell?: (c: Contract) => React.ReactNode, align?: "end"): TableColumn<Contract> => ({
    key,
    header: labelOf(key),
    cell,
    align,
  });
  return [
    col("title", (c) => <Link to={`/contracts/${c.id}`}>{c.title}</Link>),
    ...(withSupplier ? [{ key: "supplierId", header: "Supplier", cell: (c: Contract) => nameOf(c.supplierId) }] : []),
    col("reference", (c) => <span className="app-nowrap">{c.reference}</span>),
    col("status", (c) => <StatusBadge status={c.status} />),
    col("annualValue", (c) => String(c.annualValue), "end"),
    col("startDate", (c) => <span className="app-nowrap">{c.startDate}</span>),
    col("endDate", (c) => <span className="app-nowrap">{c.endDate}</span>),
    col("noticeDays", undefined, "end"),
    col("noticeBy", (c) => <span className="app-nowrap">{c.noticeBy}</span>),
    col("renewalMonths", undefined, "end"),
    col("owner"),
    col("document", (c) => (c.document ? <DocumentLink id={c.document} /> : null)),
  ];
}
