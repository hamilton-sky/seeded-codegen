import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { api, type Page, type Row } from "../lib/api";
import { Link } from "../lib/router";
import { RESOURCES, fieldLabel, fieldOf, type FieldDef, type ResourceDef, type ResourceKey } from "../resources";
import { Badge, Skeleton, Table, Td, Th } from "./ui";

export async function fetchAll(key: ResourceKey): Promise<Row[]> {
  if (RESOURCES[key].paginated) {
    const page = await api<Page>("GET", `/${key}?limit=100000`);
    return page.items;
  }
  return api<Row[]>("GET", `/${key}`);
}

/** Every row of a resource, for reference cells and dropdowns. */
export function useAllRows(key: ResourceKey | undefined) {
  return useQuery({
    queryKey: [key ?? "none", "all"],
    queryFn: () => fetchAll(key as ResourceKey),
    enabled: key !== undefined,
  });
}

export function useDisplayMap(def: ResourceDef, hide?: string): Map<string, string> | undefined {
  const refField = def.fields.find((f) => f.kind === "ref" && f.name !== hide);
  const refKey = refField?.ref;
  const all = useAllRows(refKey);
  if (!refKey || !all.data) return undefined;
  const display = RESOURCES[refKey].display;
  return new Map(all.data.map((r) => [r.id, String(r[display] ?? r.id)]));
}

const TONES: Record<string, "neutral" | "accent" | "success" | "warning" | "danger"> = {
  available: "success",
  "on-route": "accent",
  maintenance: "warning",
  planned: "neutral",
  loading: "warning",
  "in-transit": "accent",
  delivered: "success",
  refused: "danger",
  cancelled: "neutral",
  standard: "neutral",
  express: "warning",
};

export function formatValue(field: FieldDef, value: unknown, refs?: Map<string, string>): string {
  if (value === null || value === undefined) return "";
  if (field.kind === "boolean") return value ? "Yes" : "No";
  if (field.kind === "number") return typeof value === "number" ? String(value) : String(value);
  if (field.kind === "ref") return refs?.get(String(value)) ?? String(value);
  return String(value);
}

export function Value({ field, row, refs }: { field: FieldDef; row: Row; refs?: Map<string, string> }) {
  const value = row[field.name];
  const text = formatValue(field, value, refs);
  if ((field.name === "status" || field.name === "priority") && text) {
    return <Badge tone={TONES[text] ?? "neutral"}>{text}</Badge>;
  }
  if (field.kind === "ref" && field.ref && typeof value === "string") {
    return (
      <Link to={`/${field.ref}/${value}`} className="text-foreground hover:text-accent hover:underline">
        {text}
      </Link>
    );
  }
  return <>{text}</>;
}

export function RowsTable({ def, rows, hide }: { def: ResourceDef; rows: Row[]; hide?: string }) {
  const refs = useDisplayMap(def, hide);
  const columns = def.columns.filter((c) => c !== hide).map((c) => fieldOf(def, c));
  return (
    <div className="overflow-x-auto">
      <Table data-testid={`${def.path}-table`}>
        <thead>
          <tr className="border-b border-border bg-raised/50">
            {columns.map((f) => (
              <Th key={f.name} className={f.kind === "number" ? "text-right" : undefined}>
                {fieldLabel(f)}
              </Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <motion.tr
              key={row.id}
              data-testid={`${def.path}-row-${row.id}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18, delay: Math.min(i, 12) * 0.015 }}
              className="border-b border-border/70 last:border-0 hover:bg-raised/60 transition-colors"
            >
              {columns.map((f, ci) => (
                <Td key={f.name} className={f.kind === "number" ? "text-right tabular-nums" : undefined}>
                  {ci === 0 ? (
                    <Link to={`/${def.path}/${row.id}`} className="font-medium text-accent hover:underline">
                      {formatValue(f, row[f.name], refs) || row.id}
                    </Link>
                  ) : (
                    <Value field={f} row={row} refs={refs} />
                  )}
                </Td>
              ))}
            </motion.tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

export function LoadingBlock({ lines = 5 }: { lines?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-2 p-3">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className="h-6 w-full" />
      ))}
    </div>
  );
}
