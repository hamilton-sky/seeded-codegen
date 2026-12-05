import type { CostCentre } from "../../shared/costCentres.ts";
import type { Expense } from "../../shared/expenses.ts";
import { Link } from "../lib/router.tsx";
import { num } from "../lib/utils.ts";
import { Badge, rowClass, Table, Td, Th } from "./ui.tsx";

export function StatusBadge({ status }: { status: Expense["status"] }) {
  return <Badge tone={status}>{status}</Badge>;
}

export function ReceiptLink({ id }: { id: string | null }) {
  if (!id) return null;
  return (
    <a
      href={`/files/${id}`}
      target="_blank"
      rel="noreferrer"
      title="Open the receipt"
      className="inline-block max-w-[9rem] truncate align-bottom text-sm underline-offset-4 hover:underline"
    >
      {id}
    </a>
  );
}

export function ExpensesTable({
  rows,
  centres,
  showCentre = true,
}: {
  rows: Expense[];
  centres: CostCentre[];
  showCentre?: boolean;
}) {
  const byId = new Map(centres.map((c) => [c.id, c]));
  return (
    <Table data-testid="expenses-table">
      <thead>
        <tr>
          <Th>Description</Th>
          {showCentre ? <Th>Cost centre</Th> : null}
          <Th>Category</Th>
          <Th className="text-right">Amount</Th>
          <Th>Spent on</Th>
          <Th>Receipt</Th>
          <Th>Status</Th>
          <Th>Claimant id</Th>
          <Th>Approved by</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((e) => {
          const centre = byId.get(e.costCentreId);
          return (
            <tr key={e.id} data-testid={`expenses-row-${e.id}`} className={rowClass}>
              <Td className="max-w-[16rem] truncate font-medium">
                <Link to={`/ui/expenses/${e.id}`} className="underline-offset-4 hover:underline">
                  {e.description}
                </Link>
              </Td>
              {showCentre ? (
                <Td>
                  {centre ? (
                    <Link to={`/ui/cost-centres/${centre.id}`} className="underline-offset-4 hover:underline">
                      {centre.code}
                    </Link>
                  ) : (
                    e.costCentreId
                  )}
                </Td>
              ) : null}
              <Td>{e.category}</Td>
              <Td className="text-right tabular-nums">{num(e.amount)}</Td>
              <Td className="tabular-nums">{e.spentOn}</Td>
              <Td>
                <ReceiptLink id={e.receipt} />
              </Td>
              <Td>
                <StatusBadge status={e.status} />
              </Td>
              <Td>{e.claimantId}</Td>
              <Td>{e.approvedBy ?? ""}</Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
