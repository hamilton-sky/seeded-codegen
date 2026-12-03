import { motion } from "motion/react";
import type { Row } from "../lib/api";
import type { RefMaps } from "../lib/queries";
import { fieldLabel, formatValue, type FieldDef, type ResourceDef } from "../lib/resources";
import { Link } from "../lib/router";
import { Badge, Table, Td, Th } from "./ui";

export function CellValue({ field, row, maps }: { field: FieldDef; row: Row; maps: RefMaps }) {
  const v = row[field.name];
  if (field.kind === "ref" && field.ref && typeof v === "string") {
    const shown = maps[field.ref].get(v) ?? v;
    return (
      <Link href={`/ui/${field.ref}/${v}`} className="text-fg hover:text-accent hover:underline">
        {shown}
      </Link>
    );
  }
  if (field.badge && typeof v === "string") return <Badge value={v} />;
  if (field.name === "priority" && v === "express") return <Badge value={v} />;
  return <>{formatValue(v)}</>;
}

export function DataTable({
  res,
  rows,
  maps,
  exclude,
}: {
  res: ResourceDef;
  rows: Row[];
  maps: RefMaps;
  exclude?: string;
}) {
  const fields = res.fields.filter((f) => f.name !== exclude);
  return (
    <div data-testid={`${res.path}-table`}>
      <Table>
        <thead>
          <tr>
            {fields.map((f) => (
              <Th key={f.name} className={f.kind === "number" ? "text-right" : undefined}>
                {fieldLabel(res, f.name)}
              </Th>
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
              transition={{ duration: 0.18, delay: Math.min(i, 12) * 0.012 }}
              className="transition-colors hover:bg-raised/60"
            >
              {fields.map((f, j) => (
                <Td key={f.name} className={f.kind === "number" ? "text-right tabular-nums" : undefined}>
                  {j === 0 ? (
                    <Link href={`/ui/${res.path}/${row.id}`} className="font-medium text-accent hover:underline">
                      {f.kind === "ref" ? (maps[f.ref!].get(String(row[f.name])) ?? String(row[f.name])) : formatValue(row[f.name])}
                    </Link>
                  ) : (
                    <CellValue field={f} row={row} maps={maps} />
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
