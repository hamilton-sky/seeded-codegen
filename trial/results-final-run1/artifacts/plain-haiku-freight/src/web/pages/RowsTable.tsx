import { Link } from "../lib/router";
import { fieldLabel, valueText, type FieldDef, type ResourceKey, type Row } from "../lib/resources";
import { Card } from "../ui/kit";

/** A table of rows following the list rules: headers from the fields, the first column links to the row. */
export function RowsTable({
  path,
  fields,
  rows,
  nameOf,
}: {
  path: ResourceKey;
  fields: FieldDef[];
  rows: Row[];
  nameOf: (key: ResourceKey, id: string) => string;
}) {
  return (
    <Card className="overflow-x-auto">
      <table data-testid={`${path}-table`} className="w-full text-left text-sm">
        <thead className="bg-surface-raised text-muted">
          <tr>
            {fields.map((field) => (
              <th key={field.name} className="px-3 py-2 font-medium whitespace-nowrap">
                {fieldLabel(field)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              data-testid={`${path}-row-${row.id}`}
              className="border-t border-border hover:bg-surface-raised"
            >
              {fields.map((field, index) => {
                const text = valueText(field, row, nameOf);
                return (
                  <td key={field.name} className="px-3 py-2 align-top">
                    {index === 0 ? (
                      <Link to={`/ui/${path}/${row.id}`} className="text-accent hover:underline">
                        {text}
                      </Link>
                    ) : (
                      text
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
