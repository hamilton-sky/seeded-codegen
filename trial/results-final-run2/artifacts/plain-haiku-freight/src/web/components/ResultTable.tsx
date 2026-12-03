/** A list table: one header per column, one row per item, the first column linking to the detail page. */

import { Link } from "../lib/router";
import type { Row } from "../lib/api";
import { formatValue, type Column, type Lookups, type Resource } from "../resources";

export function ResultTable({
  resource,
  columns,
  rows,
  lookups,
  testId,
}: {
  resource: Resource;
  columns: Column[];
  rows: Row[];
  lookups: Lookups;
  testId: string;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table data-testid={testId} className="w-full text-left text-sm">
        <thead className="bg-muted text-muted-foreground">
          <tr>
            {columns.map((column) => (
              <th key={column.name} className="whitespace-nowrap px-3 py-2 text-xs font-medium">
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const id = String(row.id);
            return (
              <tr
                key={id}
                data-testid={`${resource.path}-row-${id}`}
                className="border-t border-border hover:bg-accent/50"
              >
                {columns.map((column, index) => {
                  const text = column.name === "id" ? id : formatValue(column.field, row[column.name], lookups);
                  return (
                    <td key={column.name} className="whitespace-nowrap px-3 py-1.5">
                      {index === 0 ? (
                        <Link to={`/ui/${resource.path}/${id}`} className="text-primary underline-offset-4 hover:underline">
                          {text}
                        </Link>
                      ) : (
                        text
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
