import { Badge } from "panel-frame-ui";
import type { Contract, ContractStatus } from "../shared/contracts.ts";
import type { Column } from "./common.tsx";
import { Link } from "./router.tsx";

const tones: Record<ContractStatus, "neutral" | "success" | "warning" | "danger"> = {
  draft: "neutral",
  active: "success",
  terminated: "danger",
  expired: "warning",
};

export function StatusBadge({ status }: { status: ContractStatus }) {
  return <Badge tone={tones[status]}>{status}</Badge>;
}

export function DocumentLink({ id }: { id: string | null }) {
  return id ? (
    <a href={`/files/${id}`} target="_blank" rel="noreferrer">
      {id}
    </a>
  ) : null;
}

export const contractColumns: Column<Contract>[] = [
  { key: "title", header: "Title", cell: (c) => <Link to={`/contracts/${c.id}`}>{c.title}</Link> },
  { key: "supplierId", header: "Supplier", cell: (c) => <Link to={`/suppliers/${c.supplierId}`}>{c.supplierName}</Link> },
  { key: "reference", header: "Reference" },
  { key: "annualValue", header: "Annual value", align: "end" },
  { key: "startDate", header: "Start date" },
  { key: "endDate", header: "End date" },
  { key: "noticeDays", header: "Notice days", align: "end" },
  { key: "renewalMonths", header: "Renewal months", align: "end" },
  { key: "owner", header: "Owner" },
  { key: "document", header: "Document", cell: (c) => <DocumentLink id={c.document} /> },
  { key: "noticeBy", header: "Notice by" },
  { key: "status", header: "Status", cell: (c) => <StatusBadge status={c.status} /> },
];
