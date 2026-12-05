import type { ReactNode } from "react";
import { Link } from "react-router";

import { fieldLabel } from "../lib/format";
import { cn } from "./ui";

export interface Column<T> {
  key: string;
  header?: string;
  cell: (row: T) => ReactNode;
}

interface DataTableProps<T extends { id: string }> {
  path: string;
  columns: Column<T>[];
  rows: T[];
  rowClass?: (row: T) => string | undefined;
}

/** A table whose first column links to the row's detail page. */
export function DataTable<T extends { id: string }>({ path, columns, rows, rowClass }: DataTableProps<T>) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
      <table data-testid={`${path}-table`} className="w-full text-left text-sm">
        <thead className="bg-muted/60 text-muted-foreground">
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className="px-4 py-2.5 font-medium">
                {column.header ?? fieldLabel(column.key)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              data-testid={`${path}-row-${row.id}`}
              className={cn("border-t border-border transition-colors hover:bg-muted/50", rowClass?.(row))}
            >
              {columns.map((column, index) => (
                <td key={column.key} className="px-4 py-2.5">
                  {index === 0 ? (
                    <Link to={`/${path}/${row.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                      {column.cell(row)}
                    </Link>
                  ) : (
                    column.cell(row)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
