import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import {
  api,
  cn,
  displayValue,
  fieldLabel,
  formatValue,
  resourceOf,
  type Field,
  type Resource,
  type Row,
} from "./lib";
import { Badge, Link } from "./ui";

export function useRows(path: string, qs = "") {
  return useQuery({
    queryKey: ["list", path, qs],
    queryFn: () => api<Row[]>("GET", `/${path}${qs ? `?${qs}` : ""}`),
  });
}

export function RefName({ refPath, id }: { refPath: string; id: string }) {
  const res = resourceOf(refPath);
  const rows = useRows(refPath);
  const row = rows.data?.find((r) => r.id === id);
  return <>{row && res ? displayValue(res, row) : id}</>;
}

const statusTone = { draft: "warn", "on-menu": "success", retired: "neutral" } as const;

export function Value({ field, row }: { field: Field; row: Row }) {
  const v = row[field.name];
  if (field.kind === "ref" && field.ref && typeof v === "string")
    return <RefName refPath={field.ref} id={v} />;
  if (field.name === "status" && typeof v === "string")
    return <Badge tone={statusTone[v as keyof typeof statusTone] ?? "neutral"}>{v}</Badge>;
  if (field.name === "lowMargin" && typeof v === "boolean")
    return <Badge tone={v ? "danger" : "success"}>{formatValue(v)}</Badge>;
  if (field.name === "margin" && typeof v === "number")
    return (
      <span className={cn("tabular-nums font-medium", row.lowMargin ? "text-danger" : "text-success")}>
        {formatValue(v)}
      </span>
    );
  return <>{formatValue(v)}</>;
}

export function RowsTable({
  res,
  rows,
  omit = [],
}: {
  res: Resource;
  rows: Row[];
  omit?: string[];
}) {
  const fields = res.fields.filter((f) => !omit.includes(f.name));
  return (
    <div
      data-testid={`${res.path}-table`}
      className="overflow-x-auto rounded-xl border border-line bg-surface shadow-paper"
    >
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line bg-raised/60 text-left">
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
              data-testid={`${res.path}-row-${row.id}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.2, delay: Math.min(i, 12) * 0.015 }}
              className={cn(
                "border-b border-line/70 last:border-0 transition-colors hover:bg-raised/70",
                row.lowMargin === true && "bg-danger-soft/50",
              )}
            >
              {fields.map((f, j) => (
                <td key={f.name} className="px-4 py-2.5 align-middle">
                  {j === 0 ? (
                    <Link
                      href={`/ui/${res.path}/${row.id}`}
                      className="font-medium text-fg underline-offset-4 hover:text-accent hover:underline"
                    >
                      <Value field={f} row={row} />
                    </Link>
                  ) : (
                    <Value field={f} row={row} />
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
