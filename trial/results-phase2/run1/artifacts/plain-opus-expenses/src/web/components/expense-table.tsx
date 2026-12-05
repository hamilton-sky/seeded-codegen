import type { CostCentre } from "../../shared/cost-centres.ts";
import type { Expense } from "../../shared/expenses.ts";
import { Link } from "../lib/router.tsx";
import { show } from "../lib/utils.ts";
import { StatusBadge, Table, Td, Th, Tr } from "./ui.tsx";

export function ExpenseTable({
  rows,
  centres,
  hideCostCentre,
}: {
  rows: Expense[];
  centres: CostCentre[] | undefined;
  hideCostCentre?: boolean;
}) {
  const codeOf = (id: string) => centres?.find((c) => c.id === id)?.code ?? "";
  return (
    <div data-testid="expenses-table">
      <Table>
        <thead>
          <tr>
            <Th>Description</Th>
            {hideCostCentre ? null : <Th>Cost centre</Th>}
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
          {rows.map((e) => (
            <Tr key={e.id} data-testid={`expenses-row-${e.id}`}>
              <Td className="max-w-72 truncate font-medium">
                <Link href={`/ui/expenses/${e.id}`} className="hover:underline">
                  {e.description}
                </Link>
              </Td>
              {hideCostCentre ? null : (
                <Td>
                  <Link href={`/ui/cost-centres/${e.costCentreId}`} className="hover:underline">
                    {codeOf(e.costCentreId)}
                  </Link>
                </Td>
              )}
              <Td>{e.category}</Td>
              <Td className="text-right tabular-nums">{show(e.amount)}</Td>
              <Td className="tabular-nums">{e.spentOn}</Td>
              <Td>
                {e.receipt ? (
                  <a href={`/files/${e.receipt}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    {e.receipt}
                  </a>
                ) : null}
              </Td>
              <Td>
                <StatusBadge status={e.status} />
              </Td>
              <Td>{e.claimantId}</Td>
              <Td>{show(e.approvedBy)}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
