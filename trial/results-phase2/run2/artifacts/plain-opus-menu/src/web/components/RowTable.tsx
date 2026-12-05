import { motion } from "motion/react";
import type { Row } from "../lib/core";
import { cn, labelOf, show } from "../lib/core";
import { useNames } from "../lib/data";
import type { FieldSpec, ResourceSpec } from "../resources";
import { Badge, Link } from "./ui";

export function fieldLabel(f: FieldSpec): string {
  return f.label ?? labelOf(f.name);
}

export function CellValue({ field, row, names }: { field: FieldSpec; row: Row; names: Map<string, string> }) {
  const v = row[field.name];
  if (field.kind === "ref") return <>{names.get(String(v)) ?? show(v)}</>;
  if (field.name === "status") {
    const tone = v === "on-menu" ? "good" : v === "retired" ? "neutral" : "warn";
    return <Badge tone={tone}>{show(v)}</Badge>;
  }
  if (field.name === "lowMargin") return <Badge tone={v ? "bad" : "good"}>{show(v)}</Badge>;
  if (field.name === "margin" && typeof v === "number") {
    return <span className={cn("tabular-nums font-medium", v < 65 ? "text-danger" : "text-success")}>{show(v)}</span>;
  }
  if (field.kind === "number") return <span className="tabular-nums">{show(v)}</span>;
  return <>{show(v)}</>;
}

export function useRefNames(spec: ResourceSpec): Record<string, Map<string, string>> {
  const dishes = useNames(spec.fields.some((f) => f.ref === "dishes") ? "dishes" : undefined);
  const ingredients = useNames(spec.fields.some((f) => f.ref === "ingredients") ? "ingredients" : undefined);
  return { dishes, ingredients };
}

export function RowTable({ spec, rows, hide = [] }: { spec: ResourceSpec; rows: Row[]; hide?: string[] }) {
  const refs = useRefNames(spec);
  const fields = spec.fields.filter((f) => !hide.includes(f.name));
  const empty = new Map<string, string>();
  return (
    <div data-testid={`${spec.path}-table`} className="overflow-x-auto rounded-xl border border-border bg-surface shadow-paper">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border bg-raised/60 text-left">
            {fields.map((f) => (
              <th key={f.name} className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted">
                {fieldLabel(f)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <motion.tr
              key={row.id}
              data-testid={`${spec.path}-row-${row.id}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: Math.min(i, 10) * 0.02 }}
              className={cn(
                "border-b border-border last:border-0 transition-colors hover:bg-raised/70",
                row.lowMargin === true && "bg-danger-surface/50",
              )}
            >
              {fields.map((f, j) => (
                <td key={f.name} className="px-4 py-2.5 align-middle">
                  {j === 0 ? (
                    <Link
                      href={`/ui/${spec.path}/${row.id}`}
                      className="font-medium text-accent underline-offset-4 hover:underline"
                    >
                      <CellValue field={f} row={row} names={f.ref ? (refs[f.ref] ?? empty) : empty} />
                    </Link>
                  ) : (
                    <CellValue field={f} row={row} names={f.ref ? (refs[f.ref] ?? empty) : empty} />
                  )}
                </td>
              ))}
            </motion.tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
