import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "panel-frame-ui";
import type { ReactNode } from "react";
import { api } from "./api.ts";
import { Link } from "./router.tsx";
import { resourceOf, type FieldDef, type ResourceDef, type ResourcePath, type Row } from "./resources.ts";

/** Every row of a resource that is not paginated, for reference names and dropdowns. */
export function useAllRows(path: ResourcePath, enabled = true) {
  return useQuery({
    queryKey: [path, "all"],
    queryFn: () => api<Row[]>("GET", `/${path}`),
    enabled,
  });
}

export function displayOf(path: ResourcePath, row: Row | undefined, id: string): string {
  const def = resourceOf(path);
  if (!row || !def?.displayField) return row ? row.id : id;
  return String(row[def.displayField] ?? id);
}

/** Looks up the display value of referenced rows (people and licences). */
export function useRefs(def: ResourceDef, omit?: string) {
  const refPaths = new Set(
    def.fields.filter((f) => f.kind === "ref" && f.ref && f.name !== omit).map((f) => f.ref!),
  );
  const people = useAllRows("people", refPaths.has("people"));
  const licences = useAllRows("licences", refPaths.has("licences"));
  const pending = (refPaths.has("people") && people.isPending) || (refPaths.has("licences") && licences.isPending);
  const name = (path: ResourcePath, id: string) => {
    const rows = path === "people" ? people.data : path === "licences" ? licences.data : undefined;
    return displayOf(path, rows?.find((r) => r.id === id), id);
  };
  return { pending, name };
}

export function formatValue(field: FieldDef, value: unknown, name: (p: ResourcePath, id: string) => string): ReactNode {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (field.kind === "ref" && field.ref) return name(field.ref, String(value));
  return String(value);
}

export function Busy({ lines = 4 }: { lines?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="app-stack">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} style={{ blockSize: "1.5rem" }} />
      ))}
    </div>
  );
}

export function DataTable({
  def,
  rows,
  omit,
  name,
  caption,
}: {
  def: ResourceDef;
  rows: Row[];
  omit?: string;
  name: (p: ResourcePath, id: string) => string;
  caption: string;
}) {
  const fields = def.fields.filter((f) => f.name !== omit);
  return (
    <div className="pf-table-wrap" data-testid={`${def.path}-table`}>
      <table className="pf-table">
        <caption className="pf-visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {fields.map((f) => (
              <th key={f.name} scope="col" data-align={f.kind === "number" ? "end" : "start"}>
                {f.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={row.id}
              data-testid={`${def.path}-row-${row.id}`}
              className="app-row"
              style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}
            >
              {fields.map((f, i) => (
                <td key={f.name} data-align={f.kind === "number" ? "end" : "start"}>
                  {i === 0 ? (
                    <Link to={`/${def.path}/${row.id}`}>{formatValue(f, row[f.name], name) || row.id}</Link>
                  ) : (
                    formatValue(f, row[f.name], name)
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

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}
